from django.conf import settings
from django.db import models


class Notification(models.Model):
    class Kind(models.TextChoices):
        EXPENSE_NEW = "EXPENSE_NEW", "New expense"
        EXPENSE_ASSIGNED = "EXPENSE_ASSIGNED", "Expense assigned"
        EXPENSE_UPDATED = "EXPENSE_UPDATED", "Expense updated"
        PAYMENT_DUE_SOON = "PAYMENT_DUE_SOON", "Payment deadline approaching"
        PAYMENT_OVERDUE = "PAYMENT_OVERDUE", "Payment overdue"
        REIMBURSEMENT_SUBMITTED = "REIMBURSEMENT_SUBMITTED", "Reimbursement submitted"
        REIMBURSEMENT_CONFIRMED = "REIMBURSEMENT_CONFIRMED", "Reimbursement confirmed"
        REIMBURSEMENT_REJECTED = "REIMBURSEMENT_REJECTED", "Reimbursement rejected"
        INVITATION = "INVITATION", "Invitation received"
        MEMBER_JOINED = "MEMBER_JOINED", "New member"
        ITINERARY_UPDATED = "ITINERARY_UPDATED", "Itinerary update"
        ANNOUNCEMENT = "ANNOUNCEMENT", "Group announcement"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    trip = models.ForeignKey("trips.Trip", null=True, blank=True, on_delete=models.CASCADE, related_name="notifications")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    kind = models.CharField(max_length=32, choices=Kind.choices)
    title = models.CharField(max_length=160)
    body = models.CharField(max_length=500, blank=True)
    link = models.CharField(max_length=255, blank=True, help_text="Frontend path to open, e.g. /trips/3/expenses")
    is_read = models.BooleanField(default=False)
    dedupe_key = models.CharField(max_length=120, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "is_read", "-created_at"])]
        constraints = [models.UniqueConstraint(fields=["user", "dedupe_key"], name="unique_notification_dedupe")]

    def __str__(self) -> str:
        return f"{self.kind} → {self.user_id}: {self.title}"
