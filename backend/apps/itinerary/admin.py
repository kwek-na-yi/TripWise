from django.contrib import admin

from .models import ItineraryDay, ItineraryStop


class StopInline(admin.TabularInline):
    model = ItineraryStop
    extra = 0
    fields = ["position", "title", "kind", "start_time", "duration_minutes", "travel_minutes", "is_locked", "visited"]


@admin.register(ItineraryDay)
class ItineraryDayAdmin(admin.ModelAdmin):
    list_display = ["trip", "date", "title"]
    inlines = [StopInline]
