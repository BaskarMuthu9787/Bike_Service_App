from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CouponViewSet,
    CreateOrderView,
    DisputeDecideView,
    DisputeListView,
    InvoiceDownloadView,
    PaymentHistoryReportView,
    PaymentHistoryView,
    RefundByAdminView,
    RefundNotReceivedView,
    RefundReceivedView,
    RefundRequestListView,
    RefundSentView,
    RefundView,
    UpiConfirmView,
    UpiInitView,
    UpiPendingView,
    UpiReportView,
    VerifyPaymentView,
)

router = DefaultRouter()
router.register("coupons", CouponViewSet, basename="coupon")

urlpatterns = [
    path("create-order/", CreateOrderView.as_view(), name="payment-create-order"),
    path("verify/", VerifyPaymentView.as_view(), name="payment-verify"),
    path("upi/init/", UpiInitView.as_view(), name="payment-upi-init"),
    path("upi/report/", UpiReportView.as_view(), name="payment-upi-report"),
    path("upi/confirm/", UpiConfirmView.as_view(), name="payment-upi-confirm"),
    path("upi/pending/", UpiPendingView.as_view(), name="payment-upi-pending"),
    path("history/", PaymentHistoryView.as_view(), name="payment-history"),
    path("history/report/", PaymentHistoryReportView.as_view(), name="payment-history-report"),
    path("refunds/", RefundRequestListView.as_view(), name="refund-list"),
    path("refunds/<int:refund_id>/sent/", RefundSentView.as_view(), name="refund-sent"),
    path("refunds/<int:refund_id>/received/", RefundReceivedView.as_view(), name="refund-received"),
    path(
        "refunds/<int:refund_id>/not-received/",
        RefundNotReceivedView.as_view(),
        name="refund-not-received",
    ),
    path("refunds/<int:refund_id>/admin/", RefundByAdminView.as_view(), name="refund-by-admin"),
    path("disputes/", DisputeListView.as_view(), name="dispute-list"),
    path("disputes/<int:dispute_id>/decide/", DisputeDecideView.as_view(), name="dispute-decide"),
    path("<int:payment_id>/invoice/", InvoiceDownloadView.as_view(), name="payment-invoice"),
    path("<int:payment_id>/refund/", RefundView.as_view(), name="payment-refund"),
    path("", include(router.urls)),
]
