from rest_framework import viewsets

from apps.core.permissions import IsAdminRole, IsCustomer

from .models import Bike
from .serializers import BikeSerializer


class BikeViewSet(viewsets.ModelViewSet):
    serializer_class = BikeSerializer

    def get_permissions(self):
        if self.request.user.role == "admin" or self.request.user.is_staff:
            return [IsAdminRole()]
        return [IsCustomer()]

    def get_queryset(self):
        qs = Bike.active.all().select_related("owner")
        if self.request.user.role == "admin" or self.request.user.is_staff:
            return qs
        return qs.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        instance.soft_delete(self.request.user)
