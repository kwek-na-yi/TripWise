"""Account security: unique identities, reset links, sessions, lockout, Google linking and onboarding."""

import re
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User

STRONG = "Wander!ng2026"
GOOGLE = "abc.apps.googleusercontent.com"


def reset_link(test):
    return re.search(r"uid=([^&\s]+)&token=([^\s]+)", mail.outbox[-1].body).groups()


class IdentityTests(APITestCase):
    def test_public_id_is_unique_uuid_and_exposed(self):
        a = User.objects.create_user(email="a@example.com", password=STRONG, display_name="A")
        b = User.objects.create_user(email="b@example.com", password=STRONG, display_name="B")
        self.assertNotEqual(a.public_id, b.public_id)
        self.client.force_authenticate(a)
        me = self.client.get("/api/auth/me/").data
        self.assertEqual(me["public_id"], str(a.public_id))
        self.assertFalse(me["needs_name"])
        self.assertTrue(me["has_password"])

    def test_email_is_normalised_and_unique(self):
        r = self.client.post("/api/auth/register/", {"email": "  Mixed@Example.COM ", "password": STRONG, "display_name": "M"})
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["user"]["email"], "mixed@example.com")
        dup = self.client.post("/api/auth/register/", {"email": "MIXED@example.com", "password": STRONG, "display_name": "M2"})
        self.assertEqual(dup.status_code, 400)
        self.assertEqual(User.objects.filter(email__iexact="mixed@example.com").count(), 1)

    def test_register_reports_whether_the_email_went_out(self):
        r = self.client.post("/api/auth/register/", {"email": "ok@example.com", "password": STRONG, "display_name": "Ok"})
        self.assertTrue(r.data["verification_email_sent"])
        with patch("apps.accounts.tokens.send_email", return_value=False):
            r = self.client.post("/api/auth/register/", {"email": "nomail@example.com", "password": STRONG, "display_name": "No"})
        self.assertEqual(r.status_code, 201)
        self.assertFalse(r.data["verification_email_sent"])

    def test_resend_verification_failure_is_not_reported_as_success(self):
        u = User.objects.create_user(email="u@example.com", password=STRONG)
        self.client.force_authenticate(u)
        with patch("apps.accounts.tokens.send_email", return_value=False):
            r = self.client.post("/api/auth/verify-email/resend/")
        self.assertEqual(r.status_code, 503)


class ResetLinkTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="carol@example.com", password=STRONG, display_name="Carol")

    def test_reset_signs_out_old_sessions_verifies_email_and_old_password_fails(self):
        login = self.client.post("/api/auth/login/", {"email": "carol@example.com", "password": STRONG})
        self.assertEqual(login.status_code, 200)
        old_refresh = login.cookies["tw_refresh"].value if "tw_refresh" in login.cookies else None
        self.client.post("/api/auth/password/reset/", {"email": "CAROL@example.com"})
        self.assertEqual(mail.outbox[-1].subject, "Reset your TripWise AI password")
        self.assertIn("1 hour", mail.outbox[-1].body)
        self.assertEqual(len(mail.outbox[-1].alternatives), 1)  # HTML + plain-text parts
        uid, token = reset_link(self)
        self.assertEqual(self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": "Fresh!Start99"}).status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_verified)
        self.assertEqual(self.client.post("/api/auth/login/", {"email": "carol@example.com", "password": STRONG}).status_code, 400)
        self.assertEqual(self.client.post("/api/auth/login/", {"email": "carol@example.com", "password": "Fresh!Start99"}).status_code, 200)
        if old_refresh:
            self.client.cookies.clear()
            self.assertEqual(self.client.post("/api/auth/token/refresh/", {"refresh": old_refresh}).status_code, 401)

    def test_expired_link_is_rejected(self):
        self.client.post("/api/auth/password/reset/", {"email": "carol@example.com"})
        uid, token = reset_link(self)
        with override_settings(PASSWORD_RESET_LINK_TIMEOUT=-1):
            r = self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": "Fresh!Start99"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["error"]["code"] if "error" in r.data else r.data.get("code"), "invalid_token")

    def test_garbage_link_and_weak_password(self):
        self.assertEqual(self.client.post("/api/auth/password/reset/confirm/", {"uid": "zz", "token": "1-abc", "new_password": "Fresh!Start99"}).status_code, 400)
        self.client.post("/api/auth/password/reset/", {"email": "carol@example.com"})
        uid, token = reset_link(self)
        self.assertEqual(self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": "password"}).status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(STRONG))

    def test_change_password_signs_out_other_devices(self):
        other = self.client.post("/api/auth/login/", {"email": "carol@example.com", "password": STRONG}).cookies
        refresh = next((m.value for k, m in other.items() if "refresh" in k), None)
        self.client.force_authenticate(self.user)
        r = self.client.post("/api/auth/password/change/", {"current_password": STRONG, "new_password": "An0ther!Trip"})
        self.assertEqual(r.status_code, 200)
        self.assertIn("access", r.data)
        self.client.force_authenticate(None)
        self.client.cookies.clear()
        self.assertEqual(self.client.post("/api/auth/token/refresh/", {"refresh": refresh}).status_code, 401)


@override_settings(LOGIN_MAX_FAILURES=3)
class LockoutTests(APITestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_user(email="dan@example.com", password=STRONG)

    def test_account_locks_after_repeated_failures_only(self):
        for _ in range(2):
            self.assertEqual(self.client.post("/api/auth/login/", {"email": "dan@example.com", "password": STRONG}).status_code, 200)
        for _ in range(3):
            self.assertEqual(self.client.post("/api/auth/login/", {"email": "Dan@example.com", "password": "nope"}).status_code, 400)
        r = self.client.post("/api/auth/login/", {"email": "dan@example.com", "password": STRONG})
        self.assertEqual(r.status_code, 429)


@override_settings(GOOGLE_OAUTH_CLIENT_ID=GOOGLE)
class GoogleLinkingTests(APITestCase):
    def google(self, email, sub="sub-1", name="Gee Oogle"):
        claims = {"aud": GOOGLE, "iss": "accounts.google.com", "email": email, "email_verified": "true", "sub": sub, "name": name}
        with patch("apps.accounts.views.GoogleAuthView._verify", return_value=claims):
            return self.client.post("/api/auth/google/", {"credential": "token"})

    def test_new_google_user_confirms_name_once(self):
        r = self.google("new@example.com")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["user"]["needs_name"])
        self.assertEqual(r.data["user"]["display_name"], "Gee Oogle")
        self.assertFalse(r.data["user"]["has_password"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        self.assertEqual(self.client.patch("/api/auth/me/", {"display_name": "   "}).status_code, 400)
        me = self.client.patch("/api/auth/me/", {"display_name": "Gigi"}).data
        self.assertFalse(me["needs_name"])
        self.client.credentials()
        again = self.google("new@example.com")  # returning: no onboarding again
        self.assertFalse(again.data["user"]["needs_name"])
        self.assertEqual(again.data["user"]["name"], "Gigi")
        self.assertEqual(User.objects.filter(email="new@example.com").count(), 1)

    def test_links_verified_account_and_keeps_its_password(self):
        u = User.objects.create_user(email="owner@example.com", password=STRONG, display_name="Owner", email_verified=True)
        r = self.google("Owner@example.com")
        self.assertEqual(r.data["user"]["public_id"], str(u.public_id))
        self.assertFalse(r.data["user"]["needs_name"])
        u.refresh_from_db()
        self.assertTrue(u.check_password(STRONG))

    def test_unverified_squatter_loses_access_when_owner_signs_in_with_google(self):
        squatter = User.objects.create_user(email="victim@example.com", password=STRONG, display_name="Squatter")
        login = self.client.post("/api/auth/login/", {"email": "victim@example.com", "password": STRONG})
        refresh = next((m.value for k, m in login.cookies.items() if "refresh" in k), None)
        self.client.cookies.clear()
        self.assertEqual(self.google("victim@example.com").status_code, 200)
        squatter.refresh_from_db()
        self.assertFalse(squatter.has_usable_password())
        self.assertEqual(self.client.post("/api/auth/login/", {"email": "victim@example.com", "password": STRONG}).status_code, 400)
        self.client.cookies.clear()
        self.assertEqual(self.client.post("/api/auth/token/refresh/", {"refresh": refresh}).status_code, 401)

    def test_different_google_account_for_same_email_is_refused(self):
        self.google("same@example.com", sub="sub-A")
        self.assertEqual(self.google("same@example.com", sub="sub-B").status_code, 409)


class PrivacyTests(APITestCase):
    def test_users_cannot_read_each_others_data(self):
        from apps.trips.models import Trip

        a = User.objects.create_user(email="a@example.com", password=STRONG, display_name="A")
        b = User.objects.create_user(email="b@example.com", password=STRONG, display_name="B")
        self.client.force_authenticate(a)
        trip = self.client.post("/api/trips/", {"name": "A's trip", "destination": "Kyoto", "start_date": "2027-01-01", "end_date": "2027-01-03", "base_currency": "SGD", "destination_currency": "JPY"}).data
        self.client.force_authenticate(b)
        self.assertEqual(self.client.get("/api/auth/me/").data["email"], "b@example.com")
        for url in (f"/api/trips/{trip['id']}/", f"/api/trips/{trip['id']}/expenses/", f"/api/trips/{trip['id']}/locations/", f"/api/trips/{trip['id']}/settlements/"):
            self.assertIn(self.client.get(url).status_code, (403, 404), url)
        self.assertNotIn(trip["id"], [t["id"] for t in self.client.get("/api/trips/").data])
        self.assertTrue(Trip.objects.filter(pk=trip["id"]).exists())
