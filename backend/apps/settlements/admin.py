from django.contrib import admin

from .models import PaymentConfirmation, Reimbursement


class HistoryInline(admin.TabularInline):
    model = PaymentConfirmation
    extra = 0
    readonly_fields = ["actor", "action", "note", "created_at"]


@admin.register(Reimbursement)
class ReimbursementAdmin(admin.ModelAdmin):
    list_display = ["trip", "payer", "recipient", "amount", "method", "status", "created_at"]
    list_filter = ["status", "method"]
    inlines = [HistoryInline]
