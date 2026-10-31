from django.contrib import admin

from .models import Banner, Notification

admin.site.register(Notification)
admin.site.register(Banner)
