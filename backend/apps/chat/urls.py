from django.urls import path

from .views import ChatAttachmentDownloadView, ChatHistoryView

urlpatterns = [
    path("<int:booking_id>/", ChatHistoryView.as_view(), name="chat-history"),
    path(
        "<int:booking_id>/messages/<int:message_id>/download/",
        ChatAttachmentDownloadView.as_view(),
        name="chat-attachment-download",
    ),
]
