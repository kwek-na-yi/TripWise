"""Transactional emails: templates, every sending flow, SMTP failures and the email_test command.

Django's test runner swaps in the in-memory backend, so nothing here can reach a real mail server.
"""

import io
import re
import smtplib
import tempfile
from pathlib import Path
from unittest import mock

from django.core import mail
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.core.email import check_smtp_connection, render_email, send_email
from apps.core.management.commands.email_test import samples
from apps.core.testing import PASSWORD, make_trip, make_user

SEND = "django.core.mail.EmailMultiAlternatives.send"
NEW_PASSWORD = "Tr@velling2027!"


def html_of(message) -> str:
    (html, mimetype), = message.alternatives
    assert mimetype == "text/html"
    return html


class TemplateTests(TestCase):
    def test_every_email_has_branded_html_and_plain_text(self):
        for name, (subject, ctx) in samples().items():
            with self.subTest(name):
                r = render_email(name, ctx, subject=subject)
                self.assertIn(ctx["action_url"], r.text)
                self.assertIn(f'href="{ctx["action_url"]}"', r.html)
                self.assertIn(ctx["action_label"], r.html)
                self.assertIn("#101d35", r.html)  # TripWise navy
                self.assertNotIn("<", r.text)  # plain text really is plain
                self.assertNotIn("{{", r.html + r.text)
                self.assertNotIn("{%", r.html + r.text)

    def test_names_are_escaped_in_html_but_not_in_text(self):
        ctx = {**samples()["trip_invitation"][1], "inviter": "Tom & <Jerry>"}
        r = render_email("trip_invitation", ctx, subject="x")
        self.assertIn("Tom &amp; &lt;Jerry&gt;", r.html)
        self.assertIn("Tom & <Jerry>", r.text)


class FlowTests(APITestCase):
    def test_registration_sends_verification_email(self):
        res = self.client.post("/api/auth/register/", {"email": "new@example.com", "password": PASSWORD, "display_name": "Nia"})
        self.assertEqual(res.status_code, 201)
        msg, = mail.outbox
        self.assertEqual(msg.to, ["new@example.com"])
        self.assertEqual(msg.subject, "Confirm your TripWise AI email address")
        link = re.search(r"http\S+/verify-email\?uid=\S+&token=\S+", msg.body).group(0)
        self.assertIn(link.replace("&", "&amp;"), html_of(msg))
        self.assertIn("Hi Nia", msg.body)
        self.assertIn("3 days", msg.body)

    def test_password_reset_and_changed_notice(self):
        user = make_user("pat@example.com", "Pat")
        self.client.post("/api/auth/password/reset/", {"email": "PAT@example.com"})
        msg, = mail.outbox
        self.assertEqual(msg.subject, "Reset your TripWise AI password")
        uid, token = re.search(r"uid=([^&\s]+)&token=(\S+)", msg.body).groups()
        self.assertIn("/reset-password?", html_of(msg))
        res = self.client.post("/api/auth/password/reset/confirm/", {"uid": uid, "token": token, "new_password": NEW_PASSWORD})
        self.assertEqual(res.status_code, 200, res.content)
        notice = mail.outbox[1]
        self.assertEqual((notice.subject, notice.to), ("Your TripWise AI password was changed", [user.email]))
        self.assertIn("using a password reset link", notice.body)
        self.assertIn("/forgot-password", notice.body)

    def test_unknown_email_gets_no_reset_email(self):
        res = self.client.post("/api/auth/password/reset/", {"email": "nobody@example.com"})
        self.assertEqual(res.status_code, 200)  # same answer either way
        self.assertEqual(mail.outbox, [])

    def test_changing_password_sends_security_notice(self):
        user = make_user("lee@example.com", "Lee")
        self.client.force_authenticate(user)
        res = self.client.post("/api/auth/password/change/", {"current_password": PASSWORD, "new_password": NEW_PASSWORD})
        self.assertEqual(res.status_code, 200, res.content)
        msg, = mail.outbox
        self.assertIn("from your account settings", msg.body)
        self.assertNotIn(NEW_PASSWORD, msg.body + html_of(msg))

    def test_trip_invitation_email(self):
        admin = make_user("ana@example.com", "Ana")
        trip = make_trip(admin, name="Seoul Weekend")
        self.client.force_authenticate(admin)
        res = self.client.post(f"/api/trips/{trip.id}/invitations/", {"email": "friend@example.com"})
        self.assertEqual(res.status_code, 201, res.content)
        msg, = mail.outbox
        self.assertEqual(msg.to, ["friend@example.com"])
        self.assertEqual(msg.subject, "Ana invited you to Seoul Weekend on TripWise")
        self.assertIn(f"/invite/{res.data['token']}", msg.body)
        self.assertIn("Taipei, Taiwan", html_of(msg))
        self.assertIn("7 days", msg.body)


class FailureTests(APITestCase):
    def test_smtp_failures_never_break_requests_or_leak_details(self):
        secret_reply = b"5.7.8 Username and Password not accepted SECRET-SERVER-TEXT"
        for exc in (smtplib.SMTPAuthenticationError(535, secret_reply), smtplib.SMTPServerDisconnected("down"), TimeoutError()):
            with self.subTest(type(exc).__name__), mock.patch(SEND, side_effect=exc), self.assertLogs("apps.core.email") as logs:
                email = f"{type(exc).__name__.lower()}@example.com"
                res = self.client.post("/api/auth/register/", {"email": email, "password": PASSWORD, "display_name": "Kim"})
                self.assertEqual(res.status_code, 201)  # the account is still created
                self.assertTrue(User.objects.filter(email=email).exists())
                text = "\n".join(logs.output)
                self.assertIn(type(exc).__name__, text)
                self.assertNotIn(email, text)
                self.assertNotIn("SECRET-SERVER-TEXT", text)
                self.assertNotIn("SECRET-SERVER-TEXT", res.content.decode())

    def test_send_email_returns_false_instead_of_raising(self):
        with mock.patch(SEND, side_effect=OSError("no route")), self.assertLogs("apps.core.email", "WARNING"):
            self.assertFalse(send_email("password_reset", "a@example.com", samples()["password_reset"][1], subject="x"))

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend", EMAIL_HOST="smtp.example.com", EMAIL_HOST_USER="u@example.com", EMAIL_HOST_PASSWORD="app-password-value")
    def test_connection_check_explains_rejected_login_without_secrets(self):
        with mock.patch("django.core.mail.backends.smtp.EmailBackend.open", side_effect=smtplib.SMTPAuthenticationError(535, b"SECRET-SERVER-TEXT")):
            ok, message = check_smtp_connection()
        self.assertFalse(ok)
        self.assertIn("App Password", message)
        self.assertNotIn("app-password-value", message)
        self.assertNotIn("SECRET-SERVER-TEXT", message)

    def test_connection_check_without_smtp(self):
        ok, message = check_smtp_connection()
        self.assertFalse(ok)
        self.assertIn("EMAIL_HOST", message)


class CommandTests(TestCase):
    def run_cmd(self, *args):
        out = io.StringIO()
        call_command("email_test", *args, stdout=out)
        return out.getvalue()

    @override_settings(EMAIL_HOST_PASSWORD="app-password-value")
    def test_status_never_prints_the_password(self):
        out = self.run_cmd()
        self.assertIn("Password:  set", out)
        self.assertNotIn("app-password-value", out)

    def test_send_is_a_dry_run_without_yes(self):
        out = self.run_cmd("--send-to", "me@example.com")
        self.assertIn("Dry run", out)
        self.assertEqual(mail.outbox, [])

    def test_send_with_yes_sends_only_samples_to_that_address(self):
        make_user("real@example.com")  # a real user must never receive test emails
        self.run_cmd("--send-to", "me@example.com", "--yes")
        self.assertEqual(len(mail.outbox), 4)
        self.assertTrue(all(m.to == ["me@example.com"] and m.subject.startswith("[Test]") for m in mail.outbox))
        self.assertTrue(all("email-test-sample-link-does-not-work" in m.body for m in mail.outbox))

    def test_single_kind_and_bad_address(self):
        self.run_cmd("--send-to", "me@example.com", "--kind", "trip_invitation", "--yes")
        self.assertEqual(len(mail.outbox), 1)
        with self.assertRaises(CommandError):
            self.run_cmd("--send-to", "not-an-email", "--yes")

    def test_preview_writes_files_and_sends_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.run_cmd("--preview", tmp)
            files = sorted(p.name for p in Path(tmp).iterdir())
        self.assertEqual(len(files), 8)
        self.assertIn("trip_invitation.html", files)
        self.assertEqual(mail.outbox, [])


class ReservedDomainTests(TestCase):
    """Test and demo accounts use reserved domains; real SMTP must not try them (each one bounces)."""

    def test_reserved_domains(self):
        from apps.core.email import is_undeliverable

        for addr in ("e2e-x@example.test", "alex@demo.tripwise.local", "a@example.com", "b@mail.example.org", "c@foo.invalid", "d@localhost"):
            self.assertTrue(is_undeliverable(addr), addr)
        for addr in ("someone@gmail.com", "team@tripwise.app", "x@examples.com"):
            self.assertFalse(is_undeliverable(addr), addr)

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend", EMAIL_HOST="smtp.invalid")
    def test_smtp_skips_reserved_without_connecting(self):
        with mock.patch("django.core.mail.backends.smtp.EmailBackend.open", side_effect=AssertionError("must not connect")):
            self.assertFalse(send_email("password_reset", "e2e-x@example.test", samples()["password_reset"][1], subject="x"))

