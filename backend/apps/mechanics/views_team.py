from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import BookingLegAssignment
from apps.bookings.serializers import ColleagueLegHistorySerializer
from apps.core.permissions import IsMechanic

from .models import MechanicWorkshopMember
from .serializers_team import CreateWorkshopMemberSerializer, MechanicWorkshopMemberSerializer
from .workshop_team import create_workshop_member, get_workshop_context, is_workshop_colleague, owner_profile_for_user


class WorkshopContextView(APIView):
    permission_classes = [IsMechanic]

    def get(self, request):
        return Response(get_workshop_context(request.user))


class WorkshopMyLegsView(APIView):
    """Colleague job history: leg assignments (open and completed)."""

    permission_classes = [IsMechanic]

    def get(self, request):
        if not is_workshop_colleague(request.user):
            return Response({"detail": "Workshop colleagues only"}, status=status.HTTP_403_FORBIDDEN)
        legs = (
            BookingLegAssignment.objects.filter(assigned_user=request.user)
            .select_related("booking")
            .order_by("-updated_at")[:100]
        )
        return Response(ColleagueLegHistorySerializer(legs, many=True, context={"request": request}).data)


class WorkshopTeamListCreateView(APIView):
    permission_classes = [IsMechanic]

    def get(self, request):
        if is_workshop_colleague(request.user):
            return Response({"detail": "Only the workshop owner can view the team"}, status=status.HTTP_403_FORBIDDEN)
        owner = owner_profile_for_user(request.user)
        if not owner:
            return Response({"detail": "Mechanic profile required"}, status=status.HTTP_404_NOT_FOUND)
        members = MechanicWorkshopMember.active.filter(owner_profile=owner).select_related("member_user")
        return Response(MechanicWorkshopMemberSerializer(members, many=True).data)

    def post(self, request):
        if is_workshop_colleague(request.user):
            return Response({"detail": "Only the workshop owner can add colleagues"}, status=status.HTTP_403_FORBIDDEN)
        serializer = CreateWorkshopMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            member = create_workshop_member(request.user, **serializer.validated_data)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MechanicWorkshopMemberSerializer(member).data, status=status.HTTP_201_CREATED)


class WorkshopTeamMemberDetailView(APIView):
    permission_classes = [IsMechanic]

    def patch(self, request, pk):
        if is_workshop_colleague(request.user):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        owner = owner_profile_for_user(request.user)
        try:
            member = MechanicWorkshopMember.active.get(pk=pk, owner_profile=owner)
        except MechanicWorkshopMember.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        is_active = request.data.get("is_active")
        if is_active is not None:
            member.is_active = bool(is_active)
            member.save(update_fields=["is_active", "updated_at"])
        display_name = request.data.get("display_name")
        if display_name:
            member.display_name = display_name
            member.save(update_fields=["display_name", "updated_at"])
        if "available_for_runs" in request.data:
            member.available_for_runs = bool(request.data["available_for_runs"])
            member.save(update_fields=["available_for_runs", "updated_at"])
        return Response(MechanicWorkshopMemberSerializer(member).data)


class WorkshopColleagueAvailabilityView(APIView):
    """Colleague toggles whether they can receive new leg requests today."""

    permission_classes = [IsMechanic]

    def patch(self, request):
        if not is_workshop_colleague(request.user):
            return Response({"detail": "Colleagues only"}, status=status.HTTP_403_FORBIDDEN)
        member = MechanicWorkshopMember.active.filter(
            member_user=request.user, is_active=True
        ).first()
        if not member:
            return Response({"detail": "Workshop membership not found"}, status=status.HTTP_404_NOT_FOUND)
        if "available_for_runs" not in request.data:
            return Response({"detail": "available_for_runs required"}, status=status.HTTP_400_BAD_REQUEST)
        member.available_for_runs = bool(request.data["available_for_runs"])
        member.save(update_fields=["available_for_runs", "updated_at"])
        return Response(MechanicWorkshopMemberSerializer(member).data)