from django.urls import path, re_path

from .car_showroom_views import (
    AdminShowroomDecideView,
    AdminShowroomsView,
    AnswerView,
    MyShowroomView,
    OrderActionView,
    OrdersView,
    RequestsView,
    ShowroomChoicesView,
    ShowroomPhotoView,
)

urlpatterns = [
    path("me/", MyShowroomView.as_view(), name="showroom-me"),
    path("choices/", ShowroomChoicesView.as_view(), name="showroom-choices"),
    path("requests/", RequestsView.as_view(), name="showroom-requests"),
    path("requests/<int:ask_id>/answer/", AnswerView.as_view(), name="showroom-answer"),
    path("orders/", OrdersView.as_view(), name="showroom-orders"),
    re_path(r"^orders/(?P<part_id>\d+)/(?P<action>ready|date|bill)/$", OrderActionView.as_view(), name="showroom-order"),
    re_path(r"^parts/(?P<part_id>\d+)/(?P<kind>photo|bill-photo)/$", ShowroomPhotoView.as_view(), name="showroom-photo"),
    path("admin/", AdminShowroomsView.as_view(), name="showroom-admin"),
    path("admin/<int:staff_id>/decide/", AdminShowroomDecideView.as_view(), name="showroom-decide"),
]
