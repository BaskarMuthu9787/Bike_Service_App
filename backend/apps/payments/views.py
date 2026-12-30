from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import Booking
from apps.core.permissions import IsAdminRole, IsCustomer, IsMechanic

from .disputes import decide_dispute, open_overdue_disputes
from .models import Coupon, Payment, PaymentDispute, RefundRequest
from .serializers import (
    AdminRefundSerializer,
    CouponSerializer,
    CreateOrderSerializer,
    DisputeDecisionSerializer,
    PaymentDisputeSerializer,
    PaymentSerializer,
    RefundRequestSerializer,
    RefundSentSerializer,
    UpiInitSerializer,
    UpiPaymentActionSerializer,
    VerifyPaymentSerializer,
)
from .pdf_reports import build_payment_history_report
from .refunds import (
    OPEN_STATUSES,
    confirm_refund_received,
    mark_refund_sent,
    refund_by_admin,
    report_refund_missing,
)
from .renderers import PDFPassthroughRenderer
from .services import PaymentService

_PDF_RENDERERS = (PDFPassthroughRenderer, JSONRenderer)


class CreateOrderView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request):
        serializer = CreateOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = Booking.active.get(pk=serializer.validated_data["booking_id"], customer=request.user)
        except Booking.DoesNotExist:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            payment = PaymentService.create_order(
                booking,
                request.user,
                purpose=serializer.validated_data["purpose"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        from django.conf import settings

        return Response(
            {
                "payment": PaymentSerializer(payment, context={"request": request}).data,
                "razorpay_key_id": settings.RAZORPAY_KEY_ID or "rzp_test_dev",
                "amount_paise": int(payment.amount * 100),
                "currency": "INR",
                "order_id": payment.razorpay_order_id,
            },
            status=status.HTTP_201_CREATED,
        )


class UpiInitView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request):
        serializer = UpiInitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = Booking.active.select_related("mechanic", "mechanic__user").get(
                pk=serializer.validated_data["booking_id"],
                customer=request.user,
            )
        except Booking.DoesNotExist:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            result = PaymentService.create_upi_payment(
                booking,
                request.user,
                serializer.validated_data["purpose"],
                serializer.validated_data["channel"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        payment = result["payment"]
        return Response(
            {
                "payment": PaymentSerializer(payment, context={"request": request}).data,
                "upi_id": result["upi_id"],
                "payee_name": result["payee_name"],
                "upi_uri": result["upi_uri"],
                "amount": str(result["amount"]),
            },
            status=status.HTTP_201_CREATED,
        )


class UpiReportView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request):
        serializer = UpiPaymentActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment = Payment.active.select_related("booking", "booking__mechanic").get(
                pk=serializer.validated_data["payment_id"],
            )
        except Payment.DoesNotExist:
            return Response({"detail": "Payment not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            payment = PaymentService.report_upi_payment(payment, request.user)
        except (ValueError, PermissionError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment, context={"request": request}).data)


class UpiConfirmView(APIView):
    permission_classes = [IsMechanic]

    def post(self, request):
        serializer = UpiPaymentActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment = Payment.active.select_related("booking", "booking__mechanic").get(
                pk=serializer.validated_data["payment_id"],
            )
        except Payment.DoesNotExist:
            return Response({"detail": "Payment not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            payment = PaymentService.confirm_upi_payment(payment, request.user)
        except (ValueError, PermissionError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment, context={"request": request}).data)


class UpiPendingView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        booking_id = request.query_params.get("booking_id")
        purpose = request.query_params.get("purpose", "final")
        if not booking_id:
            return Response({"detail": "booking_id required"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            booking = Booking.active.get(pk=booking_id)
        except Booking.DoesNotExist:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        if request.user.role == "customer" and booking.customer_id != request.user.id:
            return Response({"detail": "Not allowed"}, status=status.HTTP_403_FORBIDDEN)
        if request.user.role == "mechanic" and (
            not booking.mechanic_id or booking.mechanic.user_id != request.user.id
        ):
            return Response({"detail": "Not allowed"}, status=status.HTTP_403_FORBIDDEN)

        open_overdue_disputes()
        payment = (
            Payment.active.filter(
                booking=booking,
                purpose=purpose,
                status=Payment.Status.PENDING,
                method__in=[
                    Payment.Method.UPI_GPAY,
                    Payment.Method.UPI_PHONEPE,
                    Payment.Method.UPI_PAYTM,
                ],
            )
            .order_by("-created_at")
            .first()
        )
        if not payment:
            return Response({"payment": None})
        return Response(
            {"payment": PaymentSerializer(payment, context={"request": request}).data}
        )


class VerifyPaymentView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request):
        serializer = VerifyPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment = PaymentService.confirm_payment(
                order_id=serializer.validated_data["razorpay_order_id"],
                payment_id=serializer.validated_data["razorpay_payment_id"],
                signature=serializer.validated_data["razorpay_signature"],
                user=request.user,
            )
        except Payment.DoesNotExist:
            return Response({"detail": "Order not found"}, status=status.HTTP_404_NOT_FOUND)
        except (ValueError, PermissionError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment, context={"request": request}).data)


class PaymentHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = Payment.active.select_related("booking")
        if request.user.role == "admin" or request.user.is_staff:
            pass
        else:
            qs = qs.filter(customer=request.user)
        return Response(
            PaymentSerializer(qs[:100], many=True, context={"request": request}).data
        )


class PaymentHistoryReportView(APIView):
    """Download all captured payments as a single PDF report."""

    permission_classes = [permissions.IsAuthenticated]
    renderer_classes = _PDF_RENDERERS

    def get(self, request):
        qs = (
            Payment.active.filter(status=Payment.Status.CAPTURED)
            .select_related("booking", "booking__customer")
            .order_by("-updated_at")
        )
        if request.user.role not in ("admin",) and not request.user.is_staff:
            qs = qs.filter(customer=request.user)
        payments = list(qs[:200])
        pdf = build_payment_history_report(
            customer_name=request.user.full_name or request.user.email,
            customer_email=request.user.email,
            payments=payments,
        )
        filename = f"payment-history-{request.user.id}.pdf"
        return HttpResponse(pdf, content_type="application/pdf", headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        })


class InvoiceDownloadView(APIView):
    """Authenticated PDF bill download (avoids SPA catching /media URLs)."""

    permission_classes = [permissions.IsAuthenticated]
    renderer_classes = _PDF_RENDERERS

    def get(self, request, payment_id):
        try:
            payment = Payment.active.get(pk=payment_id)
        except Payment.DoesNotExist as exc:
            raise Http404("Payment not found") from exc

        is_owner = payment.customer_id == request.user.id
        is_admin = request.user.role == "admin" or request.user.is_staff
        if not (is_owner or is_admin):
            return Response({"detail": "Not allowed"}, status=status.HTTP_403_FORBIDDEN)

        if payment.status != Payment.Status.CAPTURED:
            return Response({"detail": "Invoice not available"}, status=status.HTTP_404_NOT_FOUND)

        if not payment.invoice_pdf or not payment.invoice_pdf.name:
            PaymentService.generate_invoice_pdf(payment)

        try:
            payment.invoice_pdf.open("rb")
        except FileNotFoundError:
            PaymentService.generate_invoice_pdf(payment)
            payment.invoice_pdf.open("rb")

        filename = f"{payment.invoice_number or f'invoice-{payment.id}'}.pdf"
        return FileResponse(
            payment.invoice_pdf.file,
            as_attachment=True,
            filename=filename,
            content_type="application/pdf",
        )


class RefundView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, payment_id):
        payment = get_object_or_404(Payment.active, pk=payment_id)
        serializer = AdminRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            payment = PaymentService.refund(
                payment,
                serializer.validated_data["amount"],
                admin=request.user,
                reference=serializer.validated_data["reference"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentSerializer(payment, context={"request": request}).data)


class RefundRequestListView(APIView):
    """Admin overview of advance refunds that are still open."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = RefundRequest.active.filter(status__in=OPEN_STATUSES).select_related("booking")[:100]
        return Response(RefundRequestSerializer(qs, many=True).data)


class RefundSentView(APIView):
    permission_classes = [IsMechanic]

    def post(self, request, refund_id):
        serializer = RefundSentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return _refund_response(
            lambda: mark_refund_sent(
                refund_id, request.user, serializer.validated_data["reference"]
            )
        )


class RefundReceivedView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request, refund_id):
        return _refund_response(lambda: confirm_refund_received(refund_id, request.user))


class RefundNotReceivedView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request, refund_id):
        return _refund_response(lambda: report_refund_missing(refund_id, request.user))


class RefundByAdminView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, refund_id):
        serializer = RefundSentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return _refund_response(
            lambda: refund_by_admin(
                refund_id, request.user, serializer.validated_data["reference"]
            )
        )


def _refund_response(action):
    try:
        refund = action()
    except (RefundRequest.DoesNotExist, PermissionError):
        # Same answer for "missing" and "not yours", so ids cannot be probed.
        return Response({"detail": "Refund not found"}, status=status.HTTP_404_NOT_FOUND)
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(RefundRequestSerializer(refund).data)


class DisputeListView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        open_overdue_disputes()
        qs = PaymentDispute.active.select_related(
            "payment__booking__mechanic__user", "payment__customer"
        )
        if request.query_params.get("status", "open") == "open":
            qs = qs.filter(status=PaymentDispute.Status.OPEN)
        return Response(
            PaymentDisputeSerializer(qs[:100], many=True, context={"request": request}).data
        )


class DisputeDecideView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, dispute_id):
        serializer = DisputeDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            dispute = decide_dispute(
                dispute_id,
                request.user,
                confirm=serializer.validated_data["decision"] == "confirm",
                note=serializer.validated_data["note"],
            )
        except PaymentDispute.DoesNotExist:
            return Response({"detail": "Dispute not found"}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PaymentDisputeSerializer(dispute, context={"request": request}).data)


class CouponViewSet(viewsets.ModelViewSet):
    queryset = Coupon.active.all()
    serializer_class = CouponSerializer

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [permissions.IsAuthenticated()]
        return [IsAdminRole()]
