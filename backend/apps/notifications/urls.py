from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import BannerViewSet, MarkReadView, NotificationListView

router = DefaultRouter()
router.register("banners", BannerViewSet, basename="banner")

urlpatterns = [
    path("", NotificationListView.as_view(), name="notifications"),
    path("<int:pk>/read/", MarkReadView.as_view(), name="notification-read"),
    path("", include(router.urls)),
]
