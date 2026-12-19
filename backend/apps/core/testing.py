"""Shared test helpers."""

from datetime import date, timedelta

from django.utils import timezone

from apps.accounts.models import User
from apps.trips.models import Trip, TripMembership

PASSWORD = "Wander!ng2026"


def make_user(email: str, name: str | None = None) -> User:
    return User.objects.create_user(email=email, password=PASSWORD, display_name=name or email.split("@")[0].title())


def make_trip(admin: User, *members: User, name="Taiwan 2026", base="TWD", budget="60000", start: date | None = None, days: int = 7) -> Trip:
    start = start or (timezone.localdate() + timedelta(days=30))
    trip = Trip.objects.create(
        name=name, destination="Taipei, Taiwan", start_date=start, end_date=start + timedelta(days=days - 1),
        base_currency_id=base, destination_currency_id="TWD", budget=budget, created_by=admin,
    )
    TripMembership.objects.create(trip=trip, user=admin, role=TripMembership.Role.ADMIN)
    for m in members:
        TripMembership.objects.create(trip=trip, user=m, role=TripMembership.Role.MEMBER)
    trip.refresh_from_db()
    return trip
