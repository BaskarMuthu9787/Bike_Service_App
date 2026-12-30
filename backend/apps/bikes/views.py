from rest_framework import viewsets

from apps.core.permissions import IsAdminRole, IsCustomer

from .car_serializers import CarSerializer
from .models import Bike, Car
from .serializers import BikeSerializer


class CarViewSet(viewsets.ModelViewSet):
    serializer_class = CarSerializer

    def get_permissions(self):
        user = self.request.user
        if user.is_authenticated and (getattr(user, "role", None) == "admin" or user.is_staff):
            return [IsAdminRole()]
        return [IsCustomer()]

    def get_queryset(self):
        qs = Car.active.all().select_related("owner")
        user = self.request.user
        if user.is_authenticated and (getattr(user, "role", None) == "admin" or user.is_staff):
            return qs
        return qs.filter(owner=user)

    def perform_destroy(self, instance):
        instance.soft_delete(self.request.user)


class BikeViewSet(viewsets.ModelViewSet):
    serializer_class = BikeSerializer

    def get_permissions(self):
        user = self.request.user
        if user.is_authenticated and (getattr(user, "role", None) == "admin" or user.is_staff):
            return [IsAdminRole()]
        return [IsCustomer()]

    def get_queryset(self):
        qs = Bike.active.all().select_related("owner")
        user = self.request.user
        if user.is_authenticated and (getattr(user, "role", None) == "admin" or user.is_staff):
            return qs
        return qs.filter(owner=user)

    def perform_destroy(self, instance):
        instance.soft_delete(self.request.user)
