from django.contrib import admin

from .models import Booking, BookingLegAssignment, BookingMedia, BookingStatusHistory, EstimateLineItem


class MediaInline(admin.TabularInline):
    model = BookingMedia
    extra = 0


class EstimateInline(admin.TabularInline):
    model = EstimateLineItem
    extra = 0


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = ("booking_number", "customer", "service_type", "status", "total_amount", "created_at")
    list_filter = ("status", "service_type")
    search_fields = ("booking_number", "customer__email", "customer__phone")
    inlines = [MediaInline, EstimateInline]


admin.site.register(BookingStatusHistory)


@admin.register(BookingLegAssignment)
class BookingLegAssignmentAdmin(admin.ModelAdmin):
    list_display = ("booking", "leg", "assigned_user", "status", "created_at")
    list_filter = ("leg", "status")
