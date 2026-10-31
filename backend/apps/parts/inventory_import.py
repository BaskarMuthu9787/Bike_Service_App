"""Parse CSV / Excel shop inventory uploads and upsert ShopInventoryItem rows."""

import csv
import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any

from django.db import transaction

from .inventory_stock_sync import sync_inventory_row_to_catalog_stock
from .models import PartShop, ShopInventoryImport, ShopInventoryItem

MANDATORY_ALIASES = {
    "sku": ("sku", "item_sku", "product_sku", "code", "part_code", "item_code"),
    "name": ("name", "product_name", "item_name", "description", "part_name", "title"),
    "price": ("price", "unit_price", "selling_price", "mrp", "rate"),
    "quantity": ("quantity", "stock", "qty", "stock_qty", "stock_quantity", "on_hand"),
    "unit": (
        "unit",
        "uom",
        "stock_keeping_unit",
        "sku_unit",
        "measure",
        "pack_size",
    ),
}


def _normalize_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")


def _map_headers(fieldnames: list[str]) -> dict[str, str]:
    normalized = {_normalize_header(h): h for h in fieldnames if h}
    mapping: dict[str, str] = {}
    for canonical, aliases in MANDATORY_ALIASES.items():
        for alias in aliases:
            if alias in normalized:
                mapping[canonical] = normalized[alias]
                break
    return mapping


def _parse_decimal(value: Any) -> Decimal:
    if value is None or value == "":
        raise ValueError("missing")
    text = str(value).strip().replace(",", "")
    text = re.sub(r"[^\d.\-]", "", text)
    if not text:
        raise ValueError("invalid number")
    return Decimal(text).quantize(Decimal("0.01"))


def _parse_int(value: Any) -> int:
    if value is None or value == "":
        raise ValueError("missing")
    text = str(value).strip().replace(",", "")
    if "." in text:
        text = text.split(".", 1)[0]
    return int(text)


def rows_from_csv_bytes(data: bytes) -> list[dict[str, Any]]:
    text = data.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValueError("CSV has no header row")
    header_map = _map_headers(list(reader.fieldnames))
    missing = [k for k in MANDATORY_ALIASES if k not in header_map]
    if missing:
        raise ValueError(f"Missing required columns: {', '.join(missing)}")

    rows: list[dict[str, Any]] = []
    for i, raw in enumerate(reader, start=2):
        if not any(str(v).strip() for v in raw.values() if v is not None):
            continue
        row = _extract_row(raw, header_map, row_number=i)
        rows.append(row)
    return rows


def rows_from_excel_bytes(data: bytes) -> list[dict[str, Any]]:
    from openpyxl import load_workbook

    wb = load_workbook(filename=io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.active
    iterator = ws.iter_rows(values_only=True)
    try:
        header_row = next(iterator)
    except StopIteration:
        raise ValueError("Excel sheet is empty")
    fieldnames = [str(c or "").strip() for c in header_row]
    header_map = _map_headers(fieldnames)
    missing = [k for k in MANDATORY_ALIASES if k not in header_map]
    if missing:
        raise ValueError(f"Missing required columns: {', '.join(missing)}")

    rows: list[dict[str, Any]] = []
    for i, cells in enumerate(iterator, start=2):
        raw = {fieldnames[idx]: cells[idx] if idx < len(cells) else None for idx in range(len(fieldnames))}
        if not any(v is not None and str(v).strip() for v in raw.values()):
            continue
        row = _extract_row(raw, header_map, row_number=i)
        rows.append(row)
    return rows


def _extract_row(raw: dict, header_map: dict[str, str], row_number: int) -> dict[str, Any]:
    def cell(key: str):
        return raw.get(header_map[key])

    try:
        sku = str(cell("sku") or "").strip()
        name = str(cell("name") or "").strip()
        price = _parse_decimal(cell("price"))
        quantity = _parse_int(cell("quantity"))
        unit = str(cell("unit") or "").strip()
    except (ValueError, InvalidOperation) as exc:
        raise ValueError(f"Row {row_number}: {exc}") from exc

    if not sku or not name or not unit:
        raise ValueError(f"Row {row_number}: sku, name, and unit are required")

    extra: dict[str, Any] = {}
    mapped_cols = set(header_map.values())
    for col, val in raw.items():
        if col in mapped_cols or val is None or str(val).strip() == "":
            continue
        extra[col] = val if not hasattr(val, "isoformat") else val.isoformat()

    return {
        "sku": sku[:80],
        "name": name[:200],
        "price": price,
        "quantity": quantity,
        "unit": unit[:40],
        "extra_attributes": extra,
    }


def rows_to_json_storage(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    stored = []
    for row in rows:
        item = {
            "sku": row["sku"],
            "name": row["name"],
            "price": str(row["price"]),
            "quantity": int(row["quantity"]),
            "unit": row["unit"],
            "extra_attributes": row.get("extra_attributes") or {},
        }
        if row.get("confidence") is not None:
            item["confidence"] = float(row["confidence"])
        stored.append(item)
    return stored


def rows_from_client(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate rows submitted from review UI before apply."""
    out = []
    for idx, raw in enumerate(rows, start=1):
        try:
            sku = str(raw.get("sku") or "").strip()
            name = str(raw.get("name") or "").strip()
            unit = str(raw.get("unit") or "").strip()
            price = _parse_decimal(raw.get("price"))
            quantity = _parse_int(raw.get("quantity"))
        except (ValueError, InvalidOperation) as exc:
            raise ValueError(f"Row {idx}: {exc}") from exc
        if not sku or not name or not unit:
            raise ValueError(f"Row {idx}: sku, name, and unit are required")
        extra = raw.get("extra_attributes")
        if not isinstance(extra, dict):
            extra = {}
        out.append(
            {
                "sku": sku[:80],
                "name": name[:200],
                "price": price,
                "quantity": quantity,
                "unit": unit[:40],
                "extra_attributes": extra,
            }
        )
    return out


def parse_upload_file(filename: str, data: bytes) -> list[dict[str, Any]]:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        return rows_from_csv_bytes(data)
    if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
        return rows_from_excel_bytes(data)
    raise ValueError("Supported formats: .csv, .xlsx")


def upsert_shop_inventory_item(
    shop: PartShop,
    row: dict[str, Any],
    user,
) -> tuple[ShopInventoryItem, bool]:
    """Create or update one shop inventory line and sync to catalog-linked stock."""
    extra = row.get("extra_attributes") or {}
    item, created = ShopInventoryItem.objects.get_or_create(
        shop=shop,
        sku=row["sku"],
        defaults={
            "name": row["name"],
            "price": row["price"],
            "quantity": row["quantity"],
            "unit": row["unit"],
            "extra_attributes": extra,
            "created_by": user,
            "updated_by": user,
        },
    )
    if not created:
        item.name = row["name"]
        item.price = row["price"]
        item.quantity = row["quantity"]
        item.unit = row["unit"]
        item.extra_attributes = extra
        item.is_deleted = False
        item.deleted_at = None
        item.updated_by = user
        item.save()
    sync_inventory_row_to_catalog_stock(
        shop,
        item.sku,
        item.name,
        item.price,
        item.quantity,
        item.unit,
        user,
        item.extra_attributes,
    )
    return item, created


@transaction.atomic
def apply_inventory_import(
    shop: PartShop,
    import_job: ShopInventoryImport,
    parsed_rows: list[dict[str, Any]],
    user,
) -> ShopInventoryImport:
    import_job.status = ShopInventoryImport.Status.PROCESSING
    import_job.rows_total = len(parsed_rows)
    import_job.save(update_fields=["status", "rows_total", "updated_at"])

    errors: list[dict[str, Any]] = []
    imported = 0

    for idx, row in enumerate(parsed_rows, start=1):
        try:
            upsert_shop_inventory_item(shop, row, user)
            imported += 1
        except Exception as exc:  # noqa: BLE001 — collect per-row errors for shop owner
            errors.append({"row": idx, "sku": row.get("sku"), "error": str(exc)})

    import_job.rows_imported = imported
    import_job.rows_failed = len(errors)
    import_job.error_details = errors
    import_job.status = (
        ShopInventoryImport.Status.COMPLETED
        if imported and not errors
        else ShopInventoryImport.Status.COMPLETED
        if imported
        else ShopInventoryImport.Status.FAILED
    )
    if not imported:
        import_job.status = ShopInventoryImport.Status.FAILED
    import_job.save()
    return import_job
