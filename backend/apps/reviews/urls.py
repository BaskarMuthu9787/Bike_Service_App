from django.urls import path

from .views import CreateReviewView, MechanicReviewsView

urlpatterns = [
    path("", CreateReviewView.as_view(), name="review-create"),
    path("mechanic/<int:mechanic_id>/", MechanicReviewsView.as_view(), name="review-mechanic"),
]
