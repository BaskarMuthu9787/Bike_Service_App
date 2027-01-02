from django.contrib import admin

from .models import (
    Booking,
    BookingLegAssignment,
    BookingMedia,
    BookingStatusHistory,
    CarShowroom,
    CarShowroomStaff,
    EstimateLineItem,
    HandoverRecord,
)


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


@admin.register(HandoverRecord)
class HandoverRecordAdmin(admin.ModelAdmin):
    list_display = ("booking", "leg", "odometer_km", "fuel_level", "verified_at")
    list_filter = ("leg",)
    exclude = ("otp_hash",)


@admin.register(BookingLegAssignment)
class BookingLegAssignmentAdmin(admin.ModelAdmin):
    list_display = ("booking", "leg", "assigned_user", "status", "created_at")
    list_filter = ("leg", "status")


@admin.register(CarShowroom)
class CarShowroomAdmin(admin.ModelAdmin):
    list_display = ("name", "brand", "phone", "address", "approximate", "added_by")
    list_filter = ("brand", "approximate")
    search_fields = ("name", "brand", "address")


@admin.register(CarShowroomStaff)
class CarShowroomStaffAdmin(admin.ModelAdmin):
    list_display = ("user", "showroom", "approval_status", "created_at")
    list_filter = ("approval_status",)
