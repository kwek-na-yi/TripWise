"""Transactional email: one place that renders TripWise's branded HTML + plain-text emails and sends them.

* Templates live in ``apps/core/templates/emails/<name>.html`` and ``<name>.txt``; both extend a shared
  navy-branded base. Every email has a plain-text part for clients that don't show HTML.
* ``send_email`` never raises. SMTP problems (wrong App Password, network down, timeout) are logged
  with the error type and SMTP code only. Recipient addresses, credentials and server replies are never
  logged or returned, so an outage can't break registration, password reset or invitations.
* SMTP settings come from the environment (see config/settings.py and backend/.env.example).
"""

from __future__ import annotations

import logging
import smtplib
import socket
from dataclasses import dataclass

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)

BRAND = {
    "navy_900": "#101d35",
    "navy_800": "#1c3154",
    "navy_700": "#243f67",
    "navy_100": "#eaf0f8",
    "navy_50": "#f3f6fb",
    "ink": "#17243a",
    "muted": "#5b6b82",
    "line": "#dbe3ee",
    "accent": "#f0bfa6",
}


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text: str
    html: str


def render_email(template: str, context: dict, *, subject: str) -> RenderedEmail:
    ctx = {"brand": BRAND, "app_name": "TripWise", "frontend_url": settings.FRONTEND_URL, "subject": subject, **context}
    text = render_to_string(f"emails/{template}.txt", ctx).strip() + "\n"
    html = render_to_string(f"emails/{template}.html", ctx)
    return RenderedEmail(subject=subject, text=text, html=html)


def _describe(exc: Exception) -> str:
    """A log-safe description: the error type and SMTP code, never the server's message or any address."""
    code = getattr(exc, "smtp_code", None)
    return f"{type(exc).__name__}{f' (SMTP {code})' if code else ''}"


# Reserved for testing and local use (RFC 2606 / RFC 6761): no mail server exists for them, so sending
# only produces bounce messages in the sender's inbox (test and demo accounts use these domains).
RESERVED_TLDS = {"test", "example", "invalid", "localhost", "local"}
RESERVED_DOMAINS = {"example.com", "example.net", "example.org"}


def is_undeliverable(address: str) -> bool:
    domain = address.rsplit("@", 1)[-1].strip().lower().rstrip(".")
    return domain in RESERVED_DOMAINS or domain.rsplit(".", 1)[-1] in RESERVED_TLDS or any(domain.endswith("." + d) for d in RESERVED_DOMAINS)


def send_email(template: str, to: str | list[str], context: dict, *, subject: str, connection=None) -> bool:
    """Render and send one email. Returns True if the server accepted it, False otherwise. Never raises."""
    recipients = [to] if isinstance(to, str) else list(to)
    if settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        # Only real delivery is filtered: console/in-memory backends never leave the machine.
        recipients = [r for r in recipients if not is_undeliverable(r)]
    if not recipients:
        logger.info("Email '%s' not sent: the address is on a reserved test domain that can't receive mail.", template)
        return False
    try:
        rendered = render_email(template, context, subject=subject)
        msg = EmailMultiAlternatives(rendered.subject, rendered.text, settings.DEFAULT_FROM_EMAIL, recipients, connection=connection)
        msg.attach_alternative(rendered.html, "text/html")
        return msg.send(fail_silently=False) > 0
    except smtplib.SMTPAuthenticationError as exc:
        logger.error("Email '%s' not sent: SMTP login failed %s. Check EMAIL_HOST_USER and the App Password in EMAIL_HOST_PASSWORD.", template, _describe(exc))
    except (smtplib.SMTPException, socket.timeout, TimeoutError, OSError) as exc:
        logger.warning("Email '%s' not sent: %s.", template, _describe(exc))
    except Exception as exc:  # noqa: BLE001 - email must never break the request that triggered it
        logger.exception("Email '%s' not sent: unexpected %s.", template, type(exc).__name__)
    return False


def smtp_status() -> dict:
    """What the server is configured to do, without secrets (for diagnostics and the test command)."""
    smtp = settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend"
    return {
        "backend": settings.EMAIL_BACKEND.split(".")[-2] if settings.EMAIL_BACKEND.count(".") >= 2 else settings.EMAIL_BACKEND,  # "smtp", "console", "locmem"
        "smtp": smtp,
        "host": settings.EMAIL_HOST if smtp else "",
        "port": settings.EMAIL_PORT if smtp else None,
        "tls": settings.EMAIL_USE_TLS if smtp else None,
        "user_set": bool(settings.EMAIL_HOST_USER),
        "password_set": bool(settings.EMAIL_HOST_PASSWORD),
        "from": settings.DEFAULT_FROM_EMAIL,
    }


def check_smtp_connection() -> tuple[bool, str]:
    """Open an SMTP connection and log in, then close it. Sends nothing."""
    if not smtp_status()["smtp"]:
        return False, "SMTP isn't configured, so emails are printed to the console. Set EMAIL_HOST, EMAIL_HOST_USER and EMAIL_HOST_PASSWORD in backend/.env."
    conn = get_connection(fail_silently=False)
    try:
        conn.open()
        return True, f"Connected to {settings.EMAIL_HOST}:{settings.EMAIL_PORT} with TLS and logged in."
    except smtplib.SMTPAuthenticationError as exc:
        return False, f"Login rejected {_describe(exc)}. Check EMAIL_HOST_USER, and that EMAIL_HOST_PASSWORD is a 16-character Google App Password (not your normal Gmail password) with 2-Step Verification on."
    except (smtplib.SMTPException, socket.timeout, TimeoutError, OSError) as exc:
        return False, f"Couldn't connect: {_describe(exc)}. Check EMAIL_HOST/EMAIL_PORT and your network or firewall."
    finally:
        try:
            conn.close()
        except Exception:  # noqa: BLE001
            pass
