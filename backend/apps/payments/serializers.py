from rest_framework import serializers

from .models import Coupon, Payment, PaymentDispute, RefundRequest


class PaymentSerializer(serializers.ModelSerializer):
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
            "razorpay_order_id",
            "razorpay_payment_id",
            "invoice_number",
            "invoice_pdf",
            "refund_amount",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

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
            "created_at",
        )
        read_only_fields = fields


class RefundSentSerializer(serializers.Serializer):
    reference = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")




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
