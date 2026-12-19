from django.conf import settings
from django.db import models
from django.db.models import F, Q


class Reimbursement(models.Model):
    """Money returned between members to settle shared expenses.

    Reimbursements are *transfers between members*, never trip expenditure:
    analytics only ever sums ``expenses.Expense``. Amounts are in the trip's
    base currency.
    """

    class Status(models.TextChoices):
        AWAITING_CONFIRMATION = "AWAITING_CONFIRMATION", "Awaiting confirmation"
        CONFIRMED = "CONFIRMED", "Confirmed"
        REJECTED = "REJECTED", "Rejected"
        CANCELLED = "CANCELLED", "Cancelled"

    class Method(models.TextChoices):
        CASH = "CASH", "Cash"
        BANK_TRANSFER = "BANK_TRANSFER", "Bank transfer"
        E_WALLET = "E_WALLET", "E-wallet (PayNow, LINE Pay…)"
        CARD = "CARD", "Card"
        OTHER = "OTHER", "Other"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="reimbursements")
    payer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reimbursements_sent", help_text="Member who owes and pays back.")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reimbursements_received", help_text="Member being paid back.")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=16, choices=Method.choices, default=Method.CASH)
    reference = models.CharField(max_length=100, blank=True)
    note = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.AWAITING_CONFIRMATION)
    rejection_reason = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["trip", "status"]), models.Index(fields=["trip", "payer", "recipient"])]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="reimbursement_amount_positive"),
            models.CheckConstraint(condition=~Q(payer=F("recipient")), name="reimbursement_distinct_parties"),
        ]

    def __str__(self) -> str:
        return f"{self.payer_id} → {self.recipient_id}: {self.amount} ({self.status})"

    @property
    def is_digital(self) -> bool:
        return self.method != self.Method.CASH


class PaymentConfirmation(models.Model):
    """Immutable history of every action taken on a reimbursement."""

    class Action(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        RECORDED = "RECORDED", "Recorded as received"
        CONFIRMED = "CONFIRMED", "Confirmed"
        REJECTED = "REJECTED", "Rejected"
        CANCELLED = "CANCELLED", "Cancelled"

    reimbursement = models.ForeignKey(Reimbursement, on_delete=models.CASCADE, related_name="history")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    action = models.CharField(max_length=10, choices=Action.choices)
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
