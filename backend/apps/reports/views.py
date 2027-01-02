import csv
from datetime import timedelta
from io import StringIO

from django.db.models import Avg, Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import Booking, CarShowroomStaff
from apps.core.permissions import IsAdminRole
from apps.mechanics.models import MechanicProfile
from apps.payments.models import Payment
from apps.reviews.models import Review


class DashboardKPIView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        from apps.payments.disputes import open_overdue_disputes
        from apps.payments.models import PaymentDispute, RefundRequest
        from apps.payments.refunds import OPEN_STATUSES

        open_overdue_disputes()
        today = timezone.localdate()
        week_ago = today - timedelta(days=7)
        bookings = Booking.active.all()
        payments = Payment.active.filter(status=Payment.Status.CAPTURED)
        return Response(
            {
                "total_customers": bookings.values("customer").distinct().count(),
                "total_mechanics": MechanicProfile.active.count(),
                "pending_mechanic_approvals": MechanicProfile.active.filter(
                    Q(approval_status="pending") | ~Q(requested_vehicle="")
                ).count(),
                "pending_showroom_approvals": CarShowroomStaff.active.filter(approval_status="pending").count(),
                "open_disputes": PaymentDispute.active.filter(
                    status=PaymentDispute.Status.OPEN
                ).count(),
                "open_refunds": RefundRequest.active.filter(status__in=OPEN_STATUSES).count(),
                "bookings_today": bookings.filter(created_at__date=today).count(),
                "bookings_week": bookings.filter(created_at__date__gte=week_ago).count(),
                "active_bookings": bookings.exclude(
                    status__in=["closed", "cancelled", "rejected", "timed_out", "paid"]
                ).count(),
                "revenue_total": payments.aggregate(s=Sum("amount"))["s"] or 0,
                "revenue_week": payments.filter(created_at__date__gte=week_ago).aggregate(s=Sum("amount"))[
                    "s"
                ]
                or 0,
                "avg_rating": Review.objects.aggregate(a=Avg("rating"))["a"] or 0,
                "status_breakdown": list(
                    bookings.values("status").annotate(count=Count("id")).order_by("-count")
                ),
            }
        )


class AnalyticsView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        days = int(request.query_params.get("days", 30))
        since = timezone.now() - timedelta(days=days)
        bookings_by_day = (
            Booking.active.filter(created_at__gte=since)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(count=Count("id"))
            .order_by("day")
        )
        revenue_by_day = (
            Payment.active.filter(status=Payment.Status.CAPTURED, created_at__gte=since)
            .annotate(day=TruncDate("created_at"))
            .values("day")
            .annotate(total=Sum("amount"))
            .order_by("day")
        )
        top_mechanics = (
            MechanicProfile.active.filter(jobs_completed__gt=0)
            .order_by("-jobs_completed", "-rating_avg")[:10]
            .values(
                "id",
                "user__first_name",
                "user__last_name",
                "jobs_completed",
                "rating_avg",
                "total_earnings",
            )
        )
        return Response(
            {
                "bookings_by_day": list(bookings_by_day),
                "revenue_by_day": list(revenue_by_day),
                "top_mechanics": list(top_mechanics),
            }
        )


class ExportBookingsCSVView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        buffer = StringIO()
        writer = csv.writer(buffer)
        writer.writerow(
            [
                "booking_number",
                "customer",
                "service_type",
                "status",
                "total_amount",
                "city",
                "created_at",
            ]
        )
        for b in Booking.active.select_related("customer")[:5000]:
            writer.writerow(
                [
                    b.booking_number,
                    b.customer.email or b.customer.phone,
                    b.service_type,
                    b.status,
                    b.total_amount,
                    b.city,
                    b.created_at.isoformat(),
                ]
            )
        response = HttpResponse(
            "\ufeff" + buffer.getvalue(),
            content_type="text/csv; charset=utf-8",
        )
        response["Content-Disposition"] = 'attachment; filename="bookings.csv"'
        return response
