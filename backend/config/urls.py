from django.contrib import admin
from django.urls import include, path, re_path
from django.conf import settings
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.core.media_views import public_media
from apps.core.views import HealthView

urlpatterns = [
    path("api/v1/health/", HealthView.as_view(), name="health"),
    path("api/v1/geo/", include("apps.core.urls")),
    path("admin/", admin.site.urls),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger"),
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/bikes/", include("apps.bikes.urls")),
    path("api/v1/cars/", include("apps.bikes.car_urls")),
    path("api/v1/mechanics/", include("apps.mechanics.urls")),
    path("api/v1/bookings/", include("apps.bookings.urls")),
    path("api/v1/car-showroom/", include("apps.bookings.car_showroom_urls")),
    path("api/v1/payments/", include("apps.payments.urls")),
    path("api/v1/chat/", include("apps.chat.urls")),
    path("api/v1/notifications/", include("apps.notifications.urls")),
    path("api/v1/reviews/", include("apps.reviews.urls")),
    path("api/v1/reports/", include("apps.reports.urls")),
    path("api/v1/parts/", include("apps.parts.urls")),
    path("api/v1/admin/", include("apps.core.admin_urls")),
]

if settings.DEBUG:
    urlpatterns += [re_path(r"^media/(?P<path>.*)$", public_media)]

