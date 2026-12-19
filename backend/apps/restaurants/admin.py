from django.contrib import admin

from .models import Restaurant


@admin.register(Restaurant)
class RestaurantAdmin(admin.ModelAdmin):
    list_display = ["location", "cuisine", "price_level", "status"]
    list_filter = ["status"]
