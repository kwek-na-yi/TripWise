from django.contrib import admin

from .models import AuditLog, Trip, TripInvitation, TripMembership


class MembershipInline(admin.TabularInline):
    model = TripMembership
    extra = 0


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    list_display = ["name", "destination", "start_date", "end_date", "base_currency", "budget"]
    search_fields = ["name", "destination"]
    inlines = [MembershipInline]


@admin.register(TripInvitation)
class TripInvitationAdmin(admin.ModelAdmin):
    list_display = ["trip", "kind", "email", "code", "status", "expires_at"]
    list_filter = ["kind", "status"]


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ["created_at", "trip", "actor", "action", "summary"]
    list_filter = ["action"]
    readonly_fields = [f.name for f in AuditLog._meta.fields]
