from django.contrib import admin

from .models import Coupon, Payment

admin.site.register(Payment)
admin.site.register(Coupon)
