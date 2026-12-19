from django.contrib import admin

from .models import Expense, ExpenseSplit, SpendingGoal, VendorPayment


class SplitInline(admin.TabularInline):
    model = ExpenseSplit
    extra = 0


@admin.register(Expense)
class ExpenseAdmin(admin.ModelAdmin):
    list_display = ["description", "trip", "amount", "currency", "base_amount", "status", "payer", "expense_date"]
    list_filter = ["status", "category", "split_method"]
    search_fields = ["description"]
    inlines = [SplitInline]


admin.site.register(VendorPayment)
admin.site.register(SpendingGoal)
