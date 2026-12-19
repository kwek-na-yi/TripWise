from django.contrib import admin

from .models import ChatMessage


@admin.register(ChatMessage)
class ChatMessageAdmin(admin.ModelAdmin):
    list_display = ["trip", "author", "kind", "created_at", "deleted_at"]
    list_filter = ["kind"]
