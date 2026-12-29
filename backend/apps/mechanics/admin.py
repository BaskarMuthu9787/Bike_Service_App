from django.contrib import admin

from .models import MechanicProfile, MechanicWorkshopMember, ServiceCategory


@admin.register(MechanicProfile)
class MechanicAdmin(admin.ModelAdmin):
    list_display = ("user", "approval_status", "is_online", "rating_avg", "jobs_completed")
    list_filter = ("approval_status", "is_online")


admin.site.register(ServiceCategory)


@admin.register(MechanicWorkshopMember)
class MechanicWorkshopMemberAdmin(admin.ModelAdmin):
    list_display = ("display_name", "owner_profile", "member_user", "is_active")
    list_filter = ("is_active",)
