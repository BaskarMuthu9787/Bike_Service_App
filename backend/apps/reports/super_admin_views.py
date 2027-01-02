from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bikes.models import Bike, Car
from apps.bookings.models import Booking, BookingStatusHistory
from apps.core.permissions import IsSuperAdminRole
from apps.mechanics.models import MechanicProfile
from apps.parts.models import PartShop, ShopOwnerProfile, ShopSale, ShopStock
from apps.payments.models import Payment

User = get_user_model()

TERMINAL_FAILURE = {Booking.Status.CANCELLED, Booking.Status.REJECTED}
TERMINAL_SUCCESS = {Booking.Status.CLOSED, Booking.Status.PAID}


class SuperAdminOverviewView(APIView):
    permission_classes = [IsSuperAdminRole]

    def get(self, request):
        today = timezone.localdate()
        week_ago = today - timedelta(days=7)
        bookings = Booking.active.all()
        payments = Payment.active.filter(status=Payment.Status.CAPTURED)

        users_by_role = {
            row["role"]: row["count"]
            for row in User.active.values("role").annotate(count=Count("id"))
        }

        return Response(
            {
                "users_by_role": users_by_role,
                "total_users": sum(users_by_role.values()),
                "total_customers": users_by_role.get(User.Role.CUSTOMER, 0),
                "total_mechanics": MechanicProfile.active.count(),
                "total_bikes": Bike.active.count(),
                "total_cars": Car.active.count(),
                "total_shops": PartShop.active.count(),
                "pending_mechanic_approvals": MechanicProfile.active.filter(
                    Q(approval_status=MechanicProfile.ApprovalStatus.PENDING) | ~Q(requested_vehicle="")
                ).count(),
                "pending_shop_approvals": ShopOwnerProfile.active.filter(
                    approval_status=ShopOwnerProfile.ApprovalStatus.PENDING
                ).count(),
                "bookings_today": bookings.filter(created_at__date=today).count(),
                "bookings_week": bookings.filter(created_at__date__gte=week_ago).count(),
                "active_bookings": bookings.exclude(
                    status__in=[
                        Booking.Status.CLOSED,
                        Booking.Status.CANCELLED,
                        Booking.Status.REJECTED,
                        Booking.Status.PAID,
                    ]
                ).count(),
                "completed_week": bookings.filter(
                    status__in=[Booking.Status.CLOSED, Booking.Status.PAID],
                    updated_at__date__gte=week_ago,
                ).count(),
                "lost_week": bookings.filter(
                    status__in=[Booking.Status.CANCELLED, Booking.Status.REJECTED],
                    updated_at__date__gte=week_ago,
                ).count(),
                "revenue_total": payments.aggregate(s=Sum("amount"))["s"] or 0,
                "revenue_week": payments.filter(created_at__date__gte=week_ago).aggregate(s=Sum("amount"))[
                    "s"
                ]
                or 0,
                "shop_sales_week": ShopSale.active.filter(created_at__date__gte=week_ago).count(),
                "status_breakdown": list(
                    bookings.values("status").annotate(count=Count("id")).order_by("-count")
                ),
            }
        )


class SuperAdminActivityView(APIView):
    """Recent booking lifecycle events for platform monitoring."""

    permission_classes = [IsSuperAdminRole]

    def get(self, request):
        limit = min(int(request.query_params.get("limit", 80)), 200)
        events = []

        history = (
            BookingStatusHistory.objects.select_related(
                "booking",
                "booking__customer",
                "booking__mechanic__user",
                "changed_by",
            )
            .order_by("-created_at")[:limit]
        )
        for h in history:
            b = h.booking
            events.append(
                {
                    "kind": "status_change",
                    "at": h.created_at.isoformat(),
                    "booking_id": b.id,
                    "booking_number": b.booking_number,
                    "customer": b.customer.email or b.customer.phone,
                    "mechanic": (
                        b.mechanic.user.full_name if b.mechanic and b.mechanic.user else None
                    ),
                    "from_status": h.from_status or None,
                    "to_status": h.to_status,
                    "changed_by": h.changed_by.full_name if h.changed_by else None,
                    "note": h.note or "",
                }
            )

        recent_bookings = (
            Booking.active.select_related("customer", "mechanic__user")
            .order_by("-created_at")[: min(30, limit)]
        )
        for b in recent_bookings:
            events.append(
                {
                    "kind": "booking_created",
                    "at": b.created_at.isoformat(),
                    "booking_id": b.id,
                    "booking_number": b.booking_number,
                    "customer": b.customer.email or b.customer.phone,
                    "mechanic": (
                        b.mechanic.user.full_name if b.mechanic and b.mechanic.user else None
                    ),
                    "from_status": None,
                    "to_status": b.status,
                    "changed_by": b.customer.full_name,
                    "note": b.service_type,
                }
            )

        events.sort(key=lambda e: e["at"], reverse=True)
        return Response({"events": events[:limit]})


class SuperAdminUsersView(APIView):
    permission_classes = [IsSuperAdminRole]

    def get(self, request):
        role = request.query_params.get("role", "").strip()
        limit = min(int(request.query_params.get("limit", 100)), 500)
        qs = User.active.all().order_by("-created_at")
        if role:
            qs = qs.filter(role=role)

        rows = []
        for u in qs[:limit]:
            extra = {}
            if u.role == User.Role.MECHANIC:
                mp = MechanicProfile.active.filter(user=u).first()
                if mp:
                    extra = {
                        "approval_status": mp.approval_status,
                        "is_online": mp.is_online,
                        "jobs_completed": mp.jobs_completed,
                    }
            elif u.role == User.Role.SHOP_OWNER:
                profile = ShopOwnerProfile.active.filter(user=u).select_related("shop").first()
                if profile:
                    extra = {
                        "shop_name": profile.shop.name,
                        "approval_status": profile.approval_status,
                    }
            elif u.role == User.Role.CUSTOMER:
                extra = {
                    "bikes_count": Bike.active.filter(owner=u).count(),
                    "cars_count": Car.active.filter(owner=u).count(),
                }

            rows.append(
                {
                    "id": u.id,
                    "email": u.email,
                    "phone": u.phone,
                    "full_name": u.full_name,
                    "role": u.role,
                    "city": u.city,
                    "is_active": u.is_active,
                    "is_verified": u.is_verified,
                    "created_at": u.created_at.isoformat(),
                    "extra": extra,
                }
            )
        return Response({"users": rows, "count": len(rows)})


class SuperAdminShopsView(APIView):
    permission_classes = [IsSuperAdminRole]

    def get(self, request):
        shops = PartShop.active.select_related("owner_profile", "owner_profile__user").order_by("name")
        rows = []
        for shop in shops:
            owner = getattr(shop, "owner_profile", None)
            stock_count = ShopStock.active.filter(shop=shop).count()
            sales_count = ShopSale.active.filter(shop=shop).count()
            rows.append(
                {
                    "id": shop.id,
                    "name": shop.name,
                    "city": shop.city,
                    "phone": shop.phone,
                    "is_active": shop.is_active,
                    "stock_lines": stock_count,
                    "sales_count": sales_count,
                    "owner": (
                        {
                            "profile_id": owner.id,
                            "user_id": owner.user_id,
                            "email": owner.user.email,
                            "full_name": owner.user.full_name,
                            "approval_status": owner.approval_status,
                        }
                        if owner
                        else None
                    ),
                }
            )
        return Response({"shops": rows})


class SuperAdminBookingsView(APIView):
    permission_classes = [IsSuperAdminRole]

    def get(self, request):
        status = request.query_params.get("status", "").strip()
        q = (request.query_params.get("q") or "").strip()
        limit = min(int(request.query_params.get("limit", 100)), 300)

        qs = Booking.active.select_related("customer", "mechanic__user", "bike", "car").order_by("-updated_at")
        if status:
            qs = qs.filter(status=status)
        if q:
            qs = qs.filter(
                Q(booking_number__icontains=q)
                | Q(customer__email__icontains=q)
                | Q(customer__phone__icontains=q)
            )

        rows = []
        for b in qs[:limit]:
            last_hist = (
                b.status_history.order_by("-created_at").first()
                if hasattr(b, "status_history")
                else None
            )
            outcome = "in_progress"
            if b.status in TERMINAL_SUCCESS:
                outcome = "completed"
            elif b.status in TERMINAL_FAILURE:
                outcome = "lost"

            rows.append(
                {
                    "id": b.id,
                    "booking_number": b.booking_number,
                    "status": b.status,
                    "outcome": outcome,
                    "service_type": b.service_type,
                    "customer": b.customer.email or b.customer.phone,
                    "customer_name": b.customer.full_name,
                    "mechanic": (
                        b.mechanic.user.full_name if b.mechanic and b.mechanic.user else None
                    ),
                    "vertical": b.vertical,
                    "vehicle": (
                        f"{(b.car or b.bike).brand} {(b.car or b.bike).model}" if b.car or b.bike else None
                    ),
                    "total_amount": str(b.total_amount),
                    "city": b.city,
                    "created_at": b.created_at.isoformat(),
                    "updated_at": b.updated_at.isoformat(),
                    "completed_at": b.completed_at.isoformat() if b.completed_at else None,
                    "paid_at": b.paid_at.isoformat() if b.paid_at else None,
                    "last_update": (
                        {
                            "at": last_hist.created_at.isoformat(),
                            "to_status": last_hist.to_status,
                            "note": last_hist.note,
                        }
                        if last_hist
                        else None
                    ),
                }
            )
        return Response({"bookings": rows, "count": len(rows)})
