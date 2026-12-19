from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import TimeStampedModel
from apps.core.uploads import receipt_upload_path


class ExpenseCategory(models.TextChoices):
    ACCOMMODATION = "ACCOMMODATION", "Accommodation"
    FOOD = "FOOD", "Food and Drinks"
    TRANSPORT = "TRANSPORT", "Transport"
    SHOPPING = "SHOPPING", "Shopping"
    ATTRACTIONS = "ATTRACTIONS", "Attractions"
    ENTERTAINMENT = "ENTERTAINMENT", "Entertainment"
    FLIGHTS = "FLIGHTS", "Flights"
    TICKETS = "TICKETS", "Tickets and Bookings"
    OTHER = "OTHER", "Other"


#: Categories usually booked before the trip; excluded from daily run-rate forecasts.
PREBOOKED_CATEGORIES = {ExpenseCategory.ACCOMMODATION, ExpenseCategory.FLIGHTS, ExpenseCategory.TICKETS}


class Expense(TimeStampedModel):
    class Status(models.TextChoices):
        PLANNED = "PLANNED", "Planned"
        PENDING = "PENDING", "Pending payment"
        PAID = "PAID", "Paid"

    class SplitMethod(models.TextChoices):
        EQUAL = "EQUAL", "Equal split"
        FIXED = "FIXED", "Fixed amounts"
        PERCENTAGE = "PERCENTAGE", "Percentages"

    class PaymentMethod(models.TextChoices):
        CASH = "CASH", "Cash"
        CARD = "CARD", "Credit / debit card"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank transfer"
        E_WALLET = "E_WALLET", "E-wallet"
        OTHER = "OTHER", "Other"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="expenses")
    description = models.CharField(max_length=200)
    category = models.CharField(max_length=16, choices=ExpenseCategory.choices, default=ExpenseCategory.OTHER)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PAID)

    # Money: original currency plus the historical rate into the trip's base currency.
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.ForeignKey("currencies.Currency", on_delete=models.PROTECT, related_name="+")
    exchange_rate = models.DecimalField(max_digits=20, decimal_places=10, help_text="1 unit of `currency` in the trip base currency at recording time.")
    rate_source = models.CharField(max_length=10, default="IDENTITY")
    rate_as_of = models.DateTimeField(null=True, blank=True, help_text="When the stored exchange rate was valid (provider/sample timestamp, or entry time for manual rates).")
    base_amount = models.DecimalField(max_digits=14, decimal_places=2, help_text="Amount converted to the trip base currency.")
    # Historical rate into the home currency (SGD), captured when the expense is recorded so
    # SGD views of old expenses never use today's rate. Null when no rate was available.
    home_currency = models.CharField(max_length=3, default="SGD")
    home_rate = models.DecimalField(max_digits=20, decimal_places=10, null=True, blank=True)
    home_rate_source = models.CharField(max_length=10, blank=True)
    home_rate_as_of = models.DateTimeField(null=True, blank=True)

    expense_date = models.DateField(default=timezone.localdate)
    payment_deadline = models.DateField(null=True, blank=True)
    payment_method = models.CharField(max_length=16, choices=PaymentMethod.choices, blank=True)
    booking_url = models.URLField(max_length=500, blank=True)
    booking_reference = models.CharField(max_length=100, blank=True)

    payer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="paid_expenses", help_text="Main payer: the person who pays (or will pay) the vendor.")
    split_method = models.CharField(max_length=10, choices=SplitMethod.choices, default=SplitMethod.EQUAL)
    receipt = models.FileField(upload_to=receipt_upload_path, null=True, blank=True)
    location = models.ForeignKey("locations.SavedLocation", null=True, blank=True, on_delete=models.SET_NULL, related_name="expenses")
    notes = models.TextField(blank=True, max_length=2000)
    paid_at = models.DateTimeField(null=True, blank=True)

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="created_expenses")
    modified_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-expense_date", "-id"]
        indexes = [models.Index(fields=["trip", "status"]), models.Index(fields=["trip", "expense_date"]), models.Index(fields=["trip", "category"])]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="expense_amount_positive"),
            models.CheckConstraint(condition=Q(exchange_rate__gt=0), name="expense_rate_positive"),
            models.CheckConstraint(condition=~Q(status="PAID") | Q(payer__isnull=False), name="paid_expense_has_payer"),
        ]

    def __str__(self) -> str:
        return f"{self.description} ({self.amount} {self.currency_id})"

    @property
    def effective_status(self) -> str:
        """PLANNED / PENDING / OVERDUE / PAID. OVERDUE is derived from the deadline."""
        if self.status == self.Status.PENDING and self.payment_deadline and self.payment_deadline < timezone.localdate():
            return "OVERDUE"
        return self.status


class ExpenseSplit(models.Model):
    """A participant's share of an expense (the participant record and the split in one row)."""

    expense = models.ForeignKey(Expense, on_delete=models.CASCADE, related_name="splits")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="expense_splits")
    share_amount = models.DecimalField(max_digits=14, decimal_places=2, help_text="Share in the expense's original currency.")
    base_share_amount = models.DecimalField(max_digits=14, decimal_places=2, help_text="Share in the trip base currency.")
    percentage = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["expense", "user"], name="unique_split_per_user"),
            models.CheckConstraint(condition=Q(share_amount__gte=0), name="split_share_non_negative"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} owes {self.share_amount} on {self.expense_id}"


class VendorPayment(models.Model):
    """Record of money paid to the vendor (created when an expense is marked paid)."""

    expense = models.ForeignKey(Expense, on_delete=models.CASCADE, related_name="vendor_payments")
    paid_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.ForeignKey("currencies.Currency", on_delete=models.PROTECT, related_name="+")
    method = models.CharField(max_length=16, choices=Expense.PaymentMethod.choices, blank=True)
    paid_at = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    reversed = models.BooleanField(default=False)

    class Meta:
        ordering = ["-paid_at"]


class SpendingGoal(models.Model):
    """Admin-set spending target for the whole trip (category blank) or one category."""

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="spending_goals")
    category = models.CharField(max_length=16, choices=ExpenseCategory.choices, blank=True)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["category"]
        constraints = [
            models.UniqueConstraint(fields=["trip", "category"], name="unique_goal_per_category"),
            models.CheckConstraint(condition=Q(amount__gt=0), name="goal_amount_positive"),
        ]
