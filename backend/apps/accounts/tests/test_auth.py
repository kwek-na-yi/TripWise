import re

from django.core import mail
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User

STRONG = "Wander!ng2026"


class RegistrationTests(APITestCase):
    def register(self, email="alice@example.com", password=STRONG, name="Alice"):
        return self.client.post("/api/auth/register/", {"email": email, "password": password, "display_name": name})

    def test_register_creates_user_profile_and_tokens(self):
        res = self.register()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIn("access", res.data)
        self.assertEqual(res.data["user"]["email"], "alice@example.com")
        self.assertEqual(res.data["user"]["profile"]["home_currency"], "SGD")
        self.assertIn("tw_refresh", res.cookies)
        self.assertTrue(res.cookies["tw_refresh"]["httponly"])
        user = User.objects.get(email="alice@example.com")
        self.assertFalse(user.email_verified)
        self.assertTrue(user.check_password(STRONG))
        self.assertEqual(len(mail.outbox), 1)

    def test_duplicate_email_rejected_case_insensitive(self):
        self.register()
        res = self.register(email="ALICE@example.com")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "validation_error")
        self.assertIn("email", res.data["error"]["details"])

    def test_weak_password_rejected(self):
        res = self.register(password="password")
        self.assertEqual(res.status_code, 400)

    def test_email_verification_flow(self):
        self.register()
        body = mail.outbox[0].body
        uid, token = re.search(r"uid=([^&\s]+)&token=([^\s]+)", body).groups()
        res = self.client.post("/api/auth/verify-email/", {"uid": uid, "token": token})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(User.objects.get(email="alice@example.com").email_verified)

    def test_verification_rejects_bad_token(self):
        self.register()
        uid = re.search(r"uid=([^&\s]+)", mail.outbox[0].body).group(1)
        res = self.client.post("/api/auth/verify-email/", {"uid": uid, "token": "bad-token"})
        self.assertEqual(res.status_code, 400)


class LoginTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="bob@example.com", password=STRONG, display_name="Bob")

    def test_login_success_and_me(self):
        res = self.client.post("/api/auth/login/", {"email": "Bob@Example.com", "password": STRONG})
        self.assertEqual(res.status_code, 200, res.content)
        access = res.data["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data["name"], "Bob")

    def test_login_wrong_password(self):
        res = self.client.post("/api/auth/login/", {"email": "bob@example.com", "password": "nope"})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["message"], "Incorrect email or password.")

    def test_protected_endpoint_requires_auth(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_refresh_via_cookie_rotates_and_logout_blacklists(self):
        self.client.post("/api/auth/login/", {"email": "bob@example.com", "password": STRONG})
        res = self.client.post("/api/auth/token/refresh/")
        self.assertEqual(res.status_code, 200)
        self.assertIn("access", res.data)
        # The user comes back with the token, so the app needs no extra /auth/me call on load.
        self.assertEqual(res.data["user"]["email"], "bob@example.com")
        old_cookie = self.client.cookies["tw_refresh"].value
        res2 = self.client.post("/api/auth/token/refresh/")
        self.assertEqual(res2.status_code, 200)
        self.assertNotEqual(self.client.cookies["tw_refresh"].value, old_cookie)
        # The rotated-out token is blacklisted.
        self.client.cookies.pop("tw_refresh")
        res3 = self.client.post("/api/auth/token/refresh/", {"refresh": old_cookie})
        self.assertEqual(res3.status_code, 401)
        # Logout clears the session.
        self.client.post("/api/auth/login/", {"email": "bob@example.com", "password": STRONG})
        self.client.post("/api/auth/logout/")
        self.assertEqual(self.client.post("/api/auth/token/refresh/").status_code, 401)

    def test_session_hint_cookie_follows_the_refresh_cookie(self):
        res = self.client.post("/api/auth/login/", {"email": "bob@example.com", "password": STRONG})
        hint, refresh = res.cookies["tw_signed_in"], res.cookies["tw_refresh"]
        # Readable by the page and holding no secret; same lifetime as the session it hints at.
        self.assertEqual((hint.value, hint["httponly"], hint["path"]), ("1", "", "/"))
        self.assertEqual(hint["max-age"], refresh["max-age"])
        self.assertTrue(refresh["httponly"])
        # Rotation renews it; logout and a failed refresh clear it.
        self.assertEqual(self.client.post("/api/auth/token/refresh/").cookies["tw_signed_in"].value, "1")
        out = self.client.post("/api/auth/logout/")
        self.assertEqual((out.cookies["tw_signed_in"].value, out.cookies["tw_signed_in"]["max-age"]), ("", 0))
        self.client.cookies["tw_refresh"] = "not-a-token"
        bad = self.client.post("/api/auth/token/refresh/")
        self.assertEqual(bad.status_code, 401)
        self.assertEqual(bad.cookies["tw_signed_in"]["max-age"], 0)

    def test_refresh_without_cookie(self):
        self.assertEqual(self.client.post("/api/auth/token/refresh/").status_code, 401)

    def test_update_profile(self):
        self.client.force_authenticate(self.user)
        res = self.client.patch("/api/auth/me/", {"display_name": "Bobby", "profile": {"home_currency": "twd", "bio": "Hi"}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["display_name"], "Bobby")
        self.assertEqual(res.data["profile"]["home_currency"], "TWD")

    def test_timezone_must_be_real(self):
        self.client.force_authenticate(self.user)
        res = self.client.patch("/api/auth/me/", {"profile": {"timezone": "Asia/Taipei"}}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["profile"]["timezone"], "Asia/Taipei")
        for bad in ["Mars/Olympus_Mons", "", "asia/taipei"]:
            res = self.client.patch("/api/auth/me/", {"profile": {"timezone": bad}}, format="json")
            self.assertEqual(res.status_code, 400, bad)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.timezone, "Asia/Taipei")

    def test_invalid_currency(self):
        self.client.force_authenticate(self.user)
        res = self.client.patch("/api/auth/me/", {"profile": {"home_currency": "12"}}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_change_password(self):
        self.client.force_authenticate(self.user)
        res = self.client.post("/api/auth/password/change/", {"current_password": STRONG, "new_password": "An0ther!Trip"})
        self.assertEqual(res.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("An0ther!Trip"))
        bad = self.client.post("/api/auth/password/change/", {"current_password": "wrong", "new_password": "An0ther!Trip"})
        self.assertEqual(bad.status_code, 400)


class PasswordResetTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="carol@example.com", password=STRONG)

    def test_reset_flow(self):
        res = self.client.post("/api/auth/password/reset/", {"email": "carol@example.com"})
        self.assertEqual(res.status_code, 200)
        uid, token = re.search(r"uid=([^&\s]+)&token=([^\s]+)", mail.outbox[0].body).groups()
        res = self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": "Fresh!Start99"})
        self.assertEqual(res.status_code, 200, res.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("Fresh!Start99"))
        # Token cannot be reused after the password changed.
        again = self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": "Other!Start99"})
        self.assertEqual(again.status_code, 400)

    def test_reset_unknown_email_does_not_leak(self):
        res = self.client.post("/api/auth/password/reset/", {"email": "nobody@example.com"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)


class GoogleAuthTests(APITestCase):
    def test_google_disabled_without_client_id(self):
        self.assertFalse(self.client.get("/api/auth/google/").data["enabled"])
        res = self.client.post("/api/auth/google/", {"credential": "x"})
        self.assertEqual(res.status_code, 501)

    @override_settings(GOOGLE_OAUTH_CLIENT_ID="abc.apps.googleusercontent.com")
    def test_google_enabled_flag(self):
        self.assertTrue(self.client.get("/api/auth/google/").data["enabled"])
