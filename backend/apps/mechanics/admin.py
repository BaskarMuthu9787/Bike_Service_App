from django.contrib import admin

from .models import MechanicProfile, ServiceCategory


@admin.register(MechanicProfile)
class MechanicAdmin(admin.ModelAdmin):
    list_display = ("user", "approval_status", "is_online", "rating_avg", "jobs_completed")
    list_filter = ("approval_status", "is_online")


admin.site.register(ServiceCategory)
