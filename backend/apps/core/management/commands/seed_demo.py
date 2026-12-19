"""Create clearly-labelled demo data for local development and screenshots.

Every demo account uses an @demo.tripwise.local address. The command refuses to
run when DEBUG is off unless --force is given. All writes go through the public
API (serializers + services) so demo data obeys the same validation as users.
"""

from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.trips.models import Trip

PASSWORD = "Wander!ng2026"
PEOPLE = [("alex", "Alex Tan"), ("bella", "Bella Lim"), ("chen", "Chen Wei"), ("dina", "Dina Rahman")]


class Command(BaseCommand):
    help = "Seed demo users and a sample Taipei trip (local development only)."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true", help="Allow running with DEBUG off.")
        parser.add_argument("--reset", action="store_true", help="Delete existing demo trips first.")

    def handle(self, *args, **opts):
        if not settings.DEBUG and not opts["force"]:
            raise CommandError("Refusing to seed demo data with DEBUG off (use --force).")
        users = {}
        for key, name in PEOPLE:
            u, created = User.objects.get_or_create(email=f"{key}@demo.tripwise.local", defaults={"display_name": name, "email_verified": True})
            if created:
                u.set_password(PASSWORD)
                u.save()
            users[key] = u
        if opts["reset"]:
            Trip.objects.filter(created_by__email__endswith="@demo.tripwise.local").delete()
        elif Trip.objects.filter(created_by=users["alex"], name="Taipei Food Trip (demo)").exists():
            self.stdout.write("Demo trip already exists (use --reset to recreate).")
            return

        c = APIClient(SERVER_NAME="localhost")

        def as_(key):
            c.force_authenticate(users[key])
            return c

        def ok(res):
            if res.status_code >= 400:
                raise CommandError(f"{res.status_code}: {res.content[:400]!r}")
            return res.json()

        today = timezone.localdate()
        start = today - timedelta(days=2)
        trip = ok(as_("alex").post("/api/trips/", {
            "name": "Taipei Food Trip (demo)", "destination": "Taipei, Taiwan", "start_date": start.isoformat(),
            "end_date": (start + timedelta(days=5)).isoformat(), "base_currency": "TWD", "destination_currency": "TWD",
            "budget": "80000", "description": "Demo data: night markets, hot springs and too much bubble tea.",
        }, format="json"))
        tid = trip["id"]
        code = ok(as_("alex").post(f"/api/trips/{tid}/invitations/code/"))["code"]
        for key in ("bella", "chen", "dina"):
            ok(as_(key).post("/api/trips/join/", {"code": code}, format="json"))
        everyone = [users[k].id for k, _ in PEOPLE]

        def expense(payer, desc, amount, category, status="PAID", day=0, people=None, currency="TWD", **extra):
            body = {
                "description": desc, "amount": amount, "currency": currency, "category": category, "status": status,
                "expense_date": (start + timedelta(days=day)).isoformat(), "split_method": "EQUAL",
                "splits": [{"user": u} for u in (people or everyone)], **extra,
            }
            if payer:
                body["payer"] = users[payer].id
            return ok(as_(payer or "alex").post(f"/api/trips/{tid}/expenses/", body, format="json"))

        expense("alex", "Flights SIN–TPE (4 pax)", "1480", "FLIGHTS", currency="SGD", day=-20)
        expense("bella", "Da'an apartment, 5 nights", "28500", "ACCOMMODATION", day=-14)
        expense("chen", "Raohe night market dinner", "1680", "FOOD", day=0)
        expense("dina", "EasyCards top-up", "2000", "TRANSPORT", day=0)
        expense("alex", "Din Tai Fung lunch", "3240", "FOOD", day=1)
        expense("bella", "Taipei 101 observatory", "2400", "ATTRACTIONS", day=1)
        expense("chen", "Bubble tea run", "520", "FOOD", day=2, people=[users["chen"].id, users["dina"].id])
        expense("alex", "Beitou hot spring private room", "3600", "ENTERTAINMENT", "PENDING", day=3, payment_deadline=(today + timedelta(days=1)).isoformat())
        expense("dina", "Jiufen day tour booking", "4800", "TICKETS", "PENDING", day=4, payment_deadline=(today - timedelta(days=1)).isoformat())
        expense(None, "Souvenir shopping (estimate)", "6000", "SHOPPING", "PLANNED", day=4)
        expense(None, "Farewell hotpot (estimate)", "4000", "FOOD", "PLANNED", day=5)

        ok(as_("alex").post(f"/api/trips/{tid}/spending-goals/", {"category": "FOOD", "amount": "15000"}, format="json"))
        ok(as_("alex").post(f"/api/trips/{tid}/spending-goals/", {"category": "", "amount": "75000"}, format="json"))

        # Reimbursements: one confirmed partial, one awaiting confirmation.
        r = ok(as_("chen").post(f"/api/trips/{tid}/reimbursements/", {"payer": users["chen"].id, "recipient": users["bella"].id, "amount": "4000", "method": "E_WALLET"}, format="json"))
        ok(as_("bella").post(f"/api/trips/{tid}/reimbursements/{r['id']}/confirm/"))
        ok(as_("dina").post(f"/api/trips/{tid}/reimbursements/", {"payer": users["dina"].id, "recipient": users["alex"].id, "amount": "1000", "method": "CASH", "note": "Cash at the hostel"}, format="json"))

        self.stdout.write(self.style.SUCCESS(f"Demo trip #{tid} ready. Log in as alex@demo.tripwise.local / {PASSWORD} (also bella, chen, dina)."))
