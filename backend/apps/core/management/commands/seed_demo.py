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

        # Saved places (user-entered demo data; coordinates for map display only).
        places = {}
        for name, addr, lat, lng, cat, dur in [
            ("Taipei 101", "No. 7, Section 5, Xinyi Rd", "25.033964", "121.564468", "ATTRACTION", 90),
            ("Elephant Mountain trailhead", "Lane 150, Section 5, Xinyi Rd", "25.027220", "121.570790", "ATTRACTION", 75),
            ("National Palace Museum", "No. 221, Sec 2, Zhishan Rd", "25.102355", "121.548493", "ATTRACTION", 180),
            ("Shilin Night Market", "No. 101, Jihe Rd", "25.088030", "121.524090", "NIGHT_MARKET", 120),
            ("Raohe Night Market", "Raohe St", "25.050960", "121.577580", "NIGHT_MARKET", 90),
        ]:
            places[name] = ok(as_("bella").post(f"/api/trips/{tid}/locations/", {"name": name, "address": addr, "latitude": lat, "longitude": lng, "category": cat, "estimated_duration_minutes": dur}, format="json"))["id"]
        days = ok(as_("alex").get(f"/api/trips/{tid}/itinerary/"))["days"]
        d = days[2]["id"]
        it = f"/api/trips/{tid}/itinerary/stops/"
        ok(as_("alex").post(it, {"day": d, "title": "Breakfast at Fu Hang Dou Jiang", "kind": "MEAL", "duration_minutes": 45, "start_time": "08:30"}, format="json"))
        ok(as_("alex").post(it, {"day": d, "location": places["Taipei 101"], "start_time": "10:00", "travel_minutes": 25, "travel_mode": "MRT", "is_locked": True, "notes": "Observatory tickets booked for 10:00"}, format="json"))
        ok(as_("bella").post(it, {"day": d, "location": places["National Palace Museum"], "travel_minutes": 40, "travel_mode": "Bus"}, format="json"))
        ok(as_("chen").post(it, {"day": d, "location": places["Elephant Mountain trailhead"], "start_time": "16:30"}, format="json"))
        ok(as_("dina").post(it, {"day": d, "location": places["Raohe Night Market"], "start_time": "18:30", "travel_minutes": 20, "travel_mode": "Taxi"}, format="json"))
        ok(as_("alex").post(it, {"day": days[3]["id"], "location": places["Shilin Night Market"], "start_time": "19:00"}, format="json"))

        # Food spots (member-entered details; no ratings are invented).
        rurl = f"/api/trips/{tid}/restaurants/"
        food = [
            ok(as_("bella").post(rurl, {"name": "Fu Hang Dou Jiang", "category": "RESTAURANT", "cuisine": "Taiwanese breakfast", "price_level": 1, "price_note": "About NT$100 per person", "hours_note": "Tue–Sun mornings (per a blog post)", "must_try": "Thick egg pancake, salty soy milk", "address": "Huashan Market, Zhongxiao E Rd", "latitude": "25.044230", "longitude": "121.525050", "status": "SHORTLIST"}, format="json")),
            ok(as_("chen").post(rurl, {"name": "Chun Shui Tang", "category": "CAFE", "cuisine": "Tea house", "price_level": 2, "must_try": "The original pearl milk tea", "dietary": "Vegetarian snacks"}, format="json")),
            ok(as_("dina").post(rurl, {"name": "Lin Dong Fang Beef Noodles", "category": "RESTAURANT", "cuisine": "Beef noodle soup", "price_level": 2, "reservation_needed": False, "must_try": "Half-tendon beef noodles", "address": "Bade Rd Sec 2"}, format="json")),
        ]
        for key, votes in (("alex", [1, 1, 0]), ("bella", [1, 0, 1]), ("chen", [1, 1, -1]), ("dina", [0, 1, 1])):
            for r, v in zip(food, votes):
                if v:
                    ok(as_(key).post(f"{rurl}{r['id']}/vote/", {"value": v}, format="json"))
        ok(as_("alex").post(f"{rurl}{food[2]['id']}/wishlist/"))

        self.stdout.write(self.style.SUCCESS(f"Demo trip #{tid} ready. Log in as alex@demo.tripwise.local / {PASSWORD} (also bella, chen, dina)."))
