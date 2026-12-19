from django.contrib import admin

from .models import SavedLocation


@admin.register(SavedLocation)
class SavedLocationAdmin(admin.ModelAdmin):
    list_display = ["name", "trip", "category", "latitude", "longitude", "visited"]
    list_filter = ["category", "data_source"]
    search_fields = ["name", "address"]
