from rest_framework import serializers

from .models import Coupon, Payment, PaymentDispute, RefundRequest


class PaymentSerializer(serializers.ModelSerializer):
    dispute_status = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = (
            "id",
            "booking",
            "amount",
            "currency",
            "purpose",
            "method",
            "status",
            "customer_reported_at",
            "confirm_due_at",
            "dispute_status",
            "razorpay_order_id",
            "razorpay_payment_id",
            "invoice_number",
            "invoice_pdf",
            "refund_amount",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_dispute_status(self, obj):
        dispute = getattr(obj, "dispute", None)
        return dispute.status if dispute else None


class RefundRequestSerializer(serializers.ModelSerializer):
    booking_number = serializers.CharField(source="booking.booking_number", read_only=True)

    class Meta:
        model = RefundRequest
        fields = (
            "id",
            "booking",
            "booking_number",
            "payer",
            "amount",
            "status",
            "reference",
            "sent_at",
            "confirmed_at",
            "escalated_at",
            "created_at",
        )
        read_only_fields = fields


class AdminRefundSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, allow_null=True, default=None
    )
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class RefundSentSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class PaymentDisputeSerializer(serializers.ModelSerializer):
    payment = PaymentSerializer(read_only=True)
    booking_id = serializers.IntegerField(source="payment.booking_id", read_only=True)
    booking_number = serializers.CharField(source="payment.booking.booking_number", read_only=True)
    booking_status = serializers.CharField(source="payment.booking.status", read_only=True)
    customer_name = serializers.CharField(source="payment.customer.full_name", read_only=True)
    customer_phone = serializers.CharField(source="payment.customer.phone", read_only=True)
    mechanic_name = serializers.SerializerMethodField()
    mechanic_phone = serializers.SerializerMethodField()

    class Meta:
        model = PaymentDispute
        fields = (
            "id",
            "status",
            "payment",
            "booking_id",
            "booking_number",
            "booking_status",
            "customer_name",
            "customer_phone",
            "mechanic_name",
            "mechanic_phone",
            "resolution_note",
            "resolved_at",
            "created_at",
        )
        read_only_fields = fields

    def _mechanic_user(self, obj):
        mechanic = obj.payment.booking.mechanic
        return mechanic.user if mechanic else None

    def get_mechanic_name(self, obj):
        user = self._mechanic_user(obj)
        return user.full_name if user else None

    def get_mechanic_phone(self, obj):
        user = self._mechanic_user(obj)
        return user.phone if user else None


class DisputeDecisionSerializer(serializers.Serializer):
    decision = serializers.ChoiceField(choices=("confirm", "reject"))
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)


class CreateOrderSerializer(serializers.Serializer):
    booking_id = serializers.IntegerField()
    purpose = serializers.ChoiceField(choices=["advance", "final", "full"], default="final")


class VerifyPaymentSerializer(serializers.Serializer):
    razorpay_order_id = serializers.CharField()
    razorpay_payment_id = serializers.CharField()
    razorpay_signature = serializers.CharField()


class UpiInitSerializer(serializers.Serializer):
    booking_id = serializers.IntegerField()
    purpose = serializers.ChoiceField(choices=["advance", "final", "full"], default="final")
    channel = serializers.ChoiceField(choices=["gpay", "phonepe", "paytm"])


class UpiPaymentActionSerializer(serializers.Serializer):
    payment_id = serializers.IntegerField()


class CouponSerializer(serializers.ModelSerializer):
    class Meta:
        model = Coupon
        fields = "__all__"
