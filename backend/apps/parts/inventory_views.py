from django.conf import settings
from django.db.models import Q
from django.http import HttpResponse
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsApprovedShopOwner, IsPlatformMonitor

from .inventory_document_extract import detect_source_type, is_document_source
from .inventory_extraction import queue_inventory_extraction
from .inventory_import import (
    apply_inventory_import,
    parse_upload_file,
    rows_from_client,
    rows_to_json_storage,
    upsert_shop_inventory_item,
)
from .inventory_serializers import (
    ShopInventoryImportSerializer,
    ShopInventoryImportSubmitSerializer,
    ShopInventoryItemCreateSerializer,
    ShopInventoryItemSerializer,
    ShopInventoryItemUpdateSerializer,
)
from .models import ShopInventoryImport, ShopInventoryItem
from .shop_views import _shop

MAX_UPLOAD_BYTES = getattr(settings, "INVENTORY_MAX_UPLOAD_BYTES", 12 * 1024 * 1024)


class ShopInventoryListView(APIView):
    """List this shop's private SKU catalog (approved shop owners only)."""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        qs = ShopInventoryItem.active.filter(shop=shop).order_by("sku")
        q = (request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(sku__icontains=q) | Q(name__icontains=q))
        return Response(ShopInventoryItemSerializer(qs[:500], many=True).data)

    def post(self, request):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        ser = ShopInventoryItemCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        brand = (data.get("brand") or "").strip()
        extra = {"brand": brand} if brand else {}
        row = {
            "sku": data["sku"].strip(),
            "name": data["name"].strip(),
            "price": data["price"],
            "quantity": data["quantity"],
            "unit": data["unit"].strip() or "piece",
            "extra_attributes": extra,
        }
        if not row["sku"]:
            return Response({"detail": "SKU is required"}, status=status.HTTP_400_BAD_REQUEST)
        if not row["name"]:
            return Response({"detail": "Product name is required"}, status=status.HTTP_400_BAD_REQUEST)
        item, created = upsert_shop_inventory_item(shop, row, request.user)
        payload = ShopInventoryItemSerializer(item).data
        payload["created"] = created
        return Response(
            payload,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ShopInventoryDetailView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def patch(self, request, item_id):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            item = ShopInventoryItem.active.get(pk=item_id, shop=shop)
        except ShopInventoryItem.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        ser = ShopInventoryItemUpdateSerializer(item, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save(updated_by=request.user)
        from .inventory_stock_sync import sync_inventory_row_to_catalog_stock

        sync_inventory_row_to_catalog_stock(
            shop,
            item.sku,
            item.name,
            item.price,
            item.quantity,
            item.unit,
            request.user,
            item.extra_attributes,
        )
        return Response(ShopInventoryItemSerializer(item).data)


class ShopInventoryImportView(APIView):
    """Upload CSV/Excel (sync parse) or PDF/image (async extract → review)."""

    permission_classes = [IsApprovedShopOwner]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        upload = request.FILES.get("file")
        if not upload:
            return Response({"detail": "file is required"}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > MAX_UPLOAD_BYTES:
            return Response(
                {"detail": f"File too large (max {MAX_UPLOAD_BYTES // (1024 * 1024)} MB)"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            source_type = detect_source_type(upload.name)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if is_document_source(source_type):
            job = ShopInventoryImport.objects.create(
                shop=shop,
                uploaded_by=request.user,
                source_file=upload,
                original_filename=upload.name,
                source_type=source_type,
                status=ShopInventoryImport.Status.PROCESSING,
                created_by=request.user,
            )
            queue_inventory_extraction(job.id)
            job.refresh_from_db()
            return Response(ShopInventoryImportSerializer(job).data, status=status.HTTP_201_CREATED)

        data = upload.read()
        try:
            parsed = parse_upload_file(upload.name, data)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if not parsed:
            return Response({"detail": "No data rows found in file"}, status=status.HTTP_400_BAD_REQUEST)

        job = ShopInventoryImport.objects.create(
            shop=shop,
            uploaded_by=request.user,
            source_file=upload,
            original_filename=upload.name,
            source_type=source_type,
            status=ShopInventoryImport.Status.PENDING_REVIEW,
            rows_total=len(parsed),
            preview_rows=rows_to_json_storage(parsed),
            created_by=request.user,
        )
        return Response(ShopInventoryImportSerializer(job).data, status=status.HTTP_201_CREATED)


class ShopInventoryImportDetailView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request, import_id):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            job = ShopInventoryImport.active.get(pk=import_id, shop=shop)
        except ShopInventoryImport.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(ShopInventoryImportSerializer(job).data)

    def patch(self, request, import_id):
        """Update preview rows before submit."""
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            job = ShopInventoryImport.active.get(pk=import_id, shop=shop)
        except ShopInventoryImport.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        if job.status != ShopInventoryImport.Status.PENDING_REVIEW:
            return Response({"detail": "Import is not open for review"}, status=status.HTTP_400_BAD_REQUEST)
        rows = request.data.get("preview_rows")
        if not isinstance(rows, list):
            return Response({"detail": "preview_rows must be a list"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validated = rows_from_client(rows)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        job.preview_rows = rows_to_json_storage(validated)
        job.rows_total = len(job.preview_rows)
        job.updated_by = request.user
        job.save(update_fields=["preview_rows", "rows_total", "updated_at", "updated_by"])
        return Response(ShopInventoryImportSerializer(job).data)

    def delete(self, request, import_id):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            job = ShopInventoryImport.active.get(pk=import_id, shop=shop)
        except ShopInventoryImport.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        if job.status not in (
            ShopInventoryImport.Status.PENDING_REVIEW,
            ShopInventoryImport.Status.PROCESSING,
        ):
            return Response({"detail": "Only pending or processing imports can be cancelled"}, status=status.HTTP_400_BAD_REQUEST)
        job.status = ShopInventoryImport.Status.CANCELLED
        job.save(update_fields=["status", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ShopInventoryImportSubmitView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def post(self, request, import_id):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            job = ShopInventoryImport.active.get(pk=import_id, shop=shop)
        except ShopInventoryImport.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        if job.status == ShopInventoryImport.Status.COMPLETED:
            payload = ShopInventoryImportSerializer(job).data
            payload["catalog_count"] = ShopInventoryItem.active.filter(shop=shop).count()
            return Response(payload)

        if job.status != ShopInventoryImport.Status.PENDING_REVIEW:
            return Response(
                {"detail": f"Import cannot be submitted (status: {job.status})"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ser = ShopInventoryImportSubmitSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        raw_rows = ser.validated_data.get("rows") or job.preview_rows
        try:
            parsed = rows_from_client(raw_rows)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        job = apply_inventory_import(shop, job, parsed, request.user)
        job.preview_rows = []
        job.updated_by = request.user
        job.save(update_fields=["preview_rows", "updated_at", "updated_by"])
        payload = ShopInventoryImportSerializer(job).data
        payload["catalog_count"] = ShopInventoryItem.active.filter(shop=shop).count()
        return Response(payload)


class ShopInventoryImportHistoryView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        shop = _shop(request.user)
        if not shop:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        qs = ShopInventoryImport.active.filter(shop=shop).order_by("-created_at")[:20]
        return Response(ShopInventoryImportSerializer(qs, many=True).data)


class ShopInventoryTemplateView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        sample = (
            "sku,name,price,quantity,unit,brand,notes\n"
            "BRK-PAD-001,Front brake pads,450,25,piece,Bosch,Popular model\n"
            "OIL-10W40-1L,Engine oil 10W40,320,40,1L,Castrol,\n"
        )
        return HttpResponse(
            sample,
            content_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="shop-inventory-template.csv"'},
        )


class PlatformShopInventoryView(APIView):
    """Admin & super admin: all shops' inventory (optional shop_id filter)."""

    permission_classes = [IsPlatformMonitor]

    def get(self, request):
        shop_id = request.query_params.get("shop_id")
        qs = ShopInventoryItem.active.select_related("shop").order_by("shop__name", "sku")
        if shop_id:
            qs = qs.filter(shop_id=shop_id)
        limit = min(int(request.query_params.get("limit", 200)), 1000)
        return Response(ShopInventoryItemSerializer(qs[:limit], many=True).data)


class PlatformShopInventoryImportsView(APIView):
    permission_classes = [IsPlatformMonitor]

    def get(self, request):
        qs = ShopInventoryImport.active.select_related("shop", "uploaded_by").order_by("-created_at")
        shop_id = request.query_params.get("shop_id")
        if shop_id:
            qs = qs.filter(shop_id=shop_id)
        limit = min(int(request.query_params.get("limit", 50)), 200)
        return Response(ShopInventoryImportSerializer(qs[:limit], many=True).data)
