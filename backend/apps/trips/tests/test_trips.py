from datetime import timedelta

from django.core import mail
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.notifications.models import Notification
from apps.trips.models import AuditLog, TripInvitation, TripMembership


class TripCreationTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.client.force_authenticate(self.alice)

    def test_create_trip_makes_creator_admin(self):
        res = self.client.post("/api/trips/", {
            "name": "Taiwan Spring", "destination": "Taipei", "start_date": "2027-03-01", "end_date": "2027-03-08",
            "base_currency": "TWD", "destination_currency": "TWD", "budget": "80000.00", "description": "Night markets!",
        })
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["my_role"], "ADMIN")
        self.assertEqual(res.data["duration_days"], 8)
        self.assertEqual(len(res.data["members"]), 1)
        self.assertEqual(res.data["status"], "UPCOMING")
        self.assertTrue(AuditLog.objects.filter(action="trip.created").exists())

    def test_create_trip_validation(self):
        res = self.client.post("/api/trips/", {"name": " ", "destination": "X", "start_date": "2027-03-08", "end_date": "2027-03-01"})
        self.assertEqual(res.status_code, 400)
        self.assertIn("name", res.data["error"]["details"])
        res = self.client.post("/api/trips/", {"name": "A", "destination": "X", "start_date": "2027-03-08", "end_date": "2027-03-01"})
        self.assertIn("end_date", res.data["error"]["details"])
        res = self.client.post("/api/trips/", {"name": "A", "destination": "X", "start_date": "2027-03-01", "end_date": "2027-03-02", "budget": "-5"})
        self.assertEqual(res.status_code, 400)
        res = self.client.post("/api/trips/", {"name": "A", "destination": "X", "start_date": "2027-03-01", "end_date": "2027-03-02", "base_currency": "ZZZ"})
        self.assertEqual(res.status_code, 400)

    def test_list_only_my_trips(self):
        bob = make_user("bob@example.com")
        make_trip(self.alice, name="Mine")
        make_trip(bob, name="Not mine")
        res = self.client.get("/api/trips/")
        self.assertEqual([t["name"] for t in res.data], ["Mine"])

    def test_status_filter(self):
        today = timezone.localdate()
        make_trip(self.alice, name="Past", start=today - timedelta(days=20), days=3)
        make_trip(self.alice, name="Now", start=today - timedelta(days=1), days=4)
        make_trip(self.alice, name="Later", start=today + timedelta(days=10))
        names = lambda s: [t["name"] for t in self.client.get("/api/trips/", {"status": s}).data]  # noqa: E731
        self.assertEqual(names("COMPLETED"), ["Past"])
        self.assertEqual(names("ONGOING"), ["Now"])
        self.assertEqual(names("UPCOMING"), ["Later"])


class TripPermissionTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin@example.com", "Admin")
        self.member = make_user("member@example.com", "Member")
        self.outsider = make_user("out@example.com", "Outsider")
        self.trip = make_trip(self.admin, self.member)

    def test_non_member_gets_404(self):
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(f"/api/trips/{self.trip.id}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/trips/{self.trip.id}/members/").status_code, 404)
        self.assertEqual(self.client.patch(f"/api/trips/{self.trip.id}/", {"name": "Hacked"}).status_code, 404)

    def test_member_cannot_edit_or_delete(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get(f"/api/trips/{self.trip.id}/").status_code, 200)
        self.assertEqual(self.client.patch(f"/api/trips/{self.trip.id}/", {"budget": "1"}).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/").status_code, 403)
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/invitations/code/").status_code, 403)

    def test_co_admin_can_edit_not_delete(self):
        TripMembership.objects.filter(user=self.member).update(role="CO_ADMIN")
        self.client.force_authenticate(self.member)
        res = self.client.patch(f"/api/trips/{self.trip.id}/", {"budget": "70000"})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["budget"], "70000.00")
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/").status_code, 403)

    def test_admin_can_delete(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/").status_code, 204)

    def test_role_changes_and_last_admin_protection(self):
        self.client.force_authenticate(self.admin)
        url = f"/api/trips/{self.trip.id}/members/{self.admin.id}/"
        res = self.client.patch(url, {"role": "MEMBER"})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "last_admin")
        res = self.client.patch(f"/api/trips/{self.trip.id}/members/{self.member.id}/", {"role": "CO_ADMIN"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["role"], "CO_ADMIN")
        # co-admins cannot change roles
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.patch(url, {"role": "MEMBER"}).status_code, 403)

    def test_member_can_leave_and_admin_can_remove(self):
        third = make_user("third@example.com")
        TripMembership.objects.create(trip=self.trip, user=third)
        self.client.force_authenticate(self.member)
        # members cannot remove others
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/members/{third.id}/").status_code, 403)
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/members/{self.member.id}/").status_code, 204)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/members/{third.id}/").status_code, 204)
        self.assertEqual(self.trip.memberships.count(), 1)


class InvitationCodeTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin@example.com", "Admin")
        self.joiner = make_user("joiner@example.com", "Joiner")
        self.trip = make_trip(self.admin)

    def generate(self):
        self.client.force_authenticate(self.admin)
        res = self.client.post(f"/api/trips/{self.trip.id}/invitations/code/")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_code_expires_after_30_minutes(self):
        data = self.generate()
        invite = TripInvitation.objects.get(code=data["code"])
        delta = invite.expires_at - invite.created_at
        self.assertAlmostEqual(delta.total_seconds(), 1800, delta=5)

    def test_join_with_valid_code(self):
        code = self.generate()["code"]
        self.client.force_authenticate(self.joiner)
        res = self.client.post("/api/trips/join/", {"code": code.lower()})
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(TripMembership.objects.filter(trip=self.trip, user=self.joiner, role="MEMBER").exists())
        self.assertTrue(Notification.objects.filter(user=self.admin, kind="MEMBER_JOINED").exists())
        # joining twice is rejected
        again = self.client.post("/api/trips/join/", {"code": code})
        self.assertEqual(again.data["error"]["code"], "already_member")

    def test_expired_code_rejected(self):
        code = self.generate()["code"]
        TripInvitation.objects.filter(code=code).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.client.force_authenticate(self.joiner)
        res = self.client.post("/api/trips/join/", {"code": code})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "code_expired")
        self.assertFalse(TripMembership.objects.filter(trip=self.trip, user=self.joiner).exists())

    def test_new_code_revokes_old_code(self):
        old = self.generate()["code"]
        self.generate()
        self.client.force_authenticate(self.joiner)
        res = self.client.post("/api/trips/join/", {"code": old})
        self.assertEqual(res.data["error"]["code"], "code_inactive")

    def test_invalid_code_and_auth_required(self):
        self.client.force_authenticate(self.joiner)
        self.assertEqual(self.client.post("/api/trips/join/", {"code": "NOPE1234"}).data["error"]["code"], "invalid_code")
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post("/api/trips/join/", {"code": "NOPE1234"}).status_code, 401)

    def test_get_active_code(self):
        data = self.generate()
        res = self.client.get(f"/api/trips/{self.trip.id}/invitations/code/")
        self.assertEqual(res.data["active"]["code"], data["code"])


class EmailInvitationTests(APITestCase):
    def setUp(self):
        self.admin = make_user("admin@example.com", "Admin")
        self.invitee = make_user("friend@example.com", "Friend")
        self.trip = make_trip(self.admin)
        self.client.force_authenticate(self.admin)

    def test_invite_and_accept(self):
        res = self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "Friend@Example.com"})
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(len(mail.outbox), 1)
        self.assertTrue(Notification.objects.filter(user=self.invitee, kind="INVITATION").exists())
        token = res.data["token"]
        self.client.force_authenticate(self.invitee)
        mine = self.client.get("/api/invitations/")
        self.assertEqual(len(mine.data), 1)
        preview = self.client.get(f"/api/invitations/{token}/")
        self.assertEqual(preview.data["trip"]["name"], self.trip.name)
        accepted = self.client.post(f"/api/invitations/{token}/", {"action": "accept"})
        self.assertEqual(accepted.status_code, 201, accepted.content)
        self.assertTrue(TripMembership.objects.filter(trip=self.trip, user=self.invitee).exists())
        # cannot be reused
        self.assertEqual(self.client.post(f"/api/invitations/{token}/").status_code, 400)

    def test_wrong_user_cannot_accept(self):
        token = self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "friend@example.com"}).data["token"]
        other = make_user("other@example.com")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(f"/api/invitations/{token}/").status_code, 403)

    def test_expired_email_invite(self):
        token = self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "friend@example.com"}).data["token"]
        TripInvitation.objects.filter(token=token).update(expires_at=timezone.now() - timedelta(minutes=1))
        self.client.force_authenticate(self.invitee)
        self.assertEqual(self.client.post(f"/api/invitations/{token}/").data["error"]["code"], "invite_expired")

    def test_cannot_invite_existing_member(self):
        res = self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "admin@example.com"})
        self.assertEqual(res.status_code, 400)

    def test_decline_and_revoke(self):
        inv = self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "friend@example.com"}).data
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/invitations/{inv['id']}/").status_code, 204)
        self.client.force_authenticate(self.invitee)
        self.assertEqual(self.client.post(f"/api/invitations/{inv['token']}/").data["error"]["code"], "invite_inactive")

    def test_activity_feed(self):
        self.client.post(f"/api/trips/{self.trip.id}/invitations/", {"email": "friend@example.com"})
        res = self.client.get(f"/api/trips/{self.trip.id}/activity/")
        self.assertEqual(res.status_code, 200)
        self.assertGreaterEqual(res.data["count"], 1)
