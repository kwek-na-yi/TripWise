"""Safely check TripWise email, step by step. Nothing is sent unless you name a recipient AND pass --yes.

    python manage.py email_test                       # show configuration (no secrets)
    python manage.py email_test --check-connection    # log in to the SMTP server; sends nothing
    python manage.py email_test --preview out/        # render every email to HTML/TXT files; sends nothing
    python manage.py email_test --send-to you@example.com            # dry run: lists what would be sent
    python manage.py email_test --send-to you@example.com --yes      # sends sample emails to that address only

Sample emails use made-up names and links that don't work, so no real account, token or trip is involved.
"""

from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError

from django.core.mail import get_connection

from apps.core.email import check_smtp_connection, render_email, send_email, smtp_status

SAMPLE_LINK = "/email-test-sample-link-does-not-work"


def samples() -> dict[str, tuple[str, dict]]:
    base = settings.FRONTEND_URL
    return {
        "verify_email": ("[Test] Confirm your TripWise email address", {
            "name": "Alex", "email": "alex@example.com", "action_url": base + SAMPLE_LINK, "action_label": "Confirm email address", "valid_for": "3 days"}),
        "password_reset": ("[Test] Reset your TripWise password", {
            "name": "Alex", "action_url": base + SAMPLE_LINK, "action_label": "Choose a new password", "valid_for": "3 days"}),
        "trip_invitation": ("[Test] Sam invited you to Seoul Weekend on TripWise", {
            "inviter": "Sam", "trip_name": "Seoul Weekend", "destination": "Seoul, South Korea", "dates": "12 Mar – 15 Mar 2027",
            "email": "alex@example.com", "action_url": base + SAMPLE_LINK, "action_label": "View invitation", "valid_for": "7 days"}),
        "password_changed": ("[Test] Your TripWise password was changed", {
            "name": "Alex", "email": "alex@example.com", "when": "20 Dec 2026 at 14:05", "how": "from your account settings",
            "action_url": base + SAMPLE_LINK, "action_label": "Reset my password"}),
    }


class Command(BaseCommand):
    help = "Check email configuration, test the SMTP login, preview templates, or send samples to one address you choose."

    def add_arguments(self, parser):
        parser.add_argument("--check-connection", action="store_true", help="Connect and log in to the SMTP server without sending anything.")
        parser.add_argument("--preview", metavar="DIR", help="Write every email as .html and .txt files to DIR. Sends nothing.")
        parser.add_argument("--send-to", metavar="EMAIL", help="Address to receive sample emails (use your own).")
        parser.add_argument("--kind", choices=["all", *samples().keys()], default="all", help="Which sample to send (default: all).")
        parser.add_argument("--yes", action="store_true", help="Actually send. Without it, --send-to is a dry run.")

    def handle(self, *args, **opts):
        st = smtp_status()
        self.stdout.write(self.style.MIGRATE_HEADING("Email configuration"))
        self.stdout.write(f"  Backend:   {st['backend']}{'' if st['smtp'] else '  (emails are printed to the console, not sent)'}")
        if st["smtp"]:
            self.stdout.write(f"  Server:    {st['host']}:{st['port']}  TLS={'on' if st['tls'] else 'off'}")
        self.stdout.write(f"  Username:  {'set' if st['user_set'] else 'MISSING'}")
        self.stdout.write(f"  Password:  {'set' if st['password_set'] else 'MISSING'} (never shown)")
        self.stdout.write(f"  From:      {st['from']}")

        if opts["preview"]:
            out = Path(opts["preview"])
            out.mkdir(parents=True, exist_ok=True)
            for name, (subject, ctx) in samples().items():
                r = render_email(name, ctx, subject=subject)
                (out / f"{name}.html").write_text(r.html, encoding="utf-8")
                (out / f"{name}.txt").write_text(r.text, encoding="utf-8")
            self.stdout.write(self.style.SUCCESS(f"Wrote {len(samples())} previews to {out.resolve()} (nothing sent)."))

        if opts["check_connection"]:
            ok, message = check_smtp_connection()
            self.stdout.write((self.style.SUCCESS if ok else self.style.ERROR)(("OK: " if ok else "FAILED: ") + message))
            if not ok:
                raise CommandError("SMTP connection check failed.")

        if opts["send_to"]:
            try:
                validate_email(opts["send_to"])
            except ValidationError:
                raise CommandError("--send-to must be a valid email address.") from None
            chosen = samples() if opts["kind"] == "all" else {opts["kind"]: samples()[opts["kind"]]}
            if not opts["yes"]:
                self.stdout.write(self.style.WARNING(f"Dry run: would send {len(chosen)} sample email(s) ({', '.join(chosen)}) to {opts['send_to']}. Add --yes to send."))
                return
            if not st["smtp"]:
                self.stdout.write(self.style.WARNING("SMTP isn't configured, so these will only be printed to the console."))
            conn = get_connection()
            sent = 0
            try:
                conn.open()
                for name, (subject, ctx) in chosen.items():
                    ok = send_email(name, opts["send_to"], ctx, subject=subject, connection=conn)
                    sent += ok
                    self.stdout.write(f"  {'sent  ' if ok else 'FAILED'} {name}")
            except Exception as exc:  # noqa: BLE001 - report the type only
                raise CommandError(f"Couldn't send: {type(exc).__name__}. Run with --check-connection for details.") from None
            finally:
                conn.close()
            if sent != len(chosen):
                raise CommandError(f"Only {sent} of {len(chosen)} emails were accepted. See the log above.")
            self.stdout.write(self.style.SUCCESS(f"Sent {sent} sample email(s) to {opts['send_to']}. Check the inbox (and Spam)."))
