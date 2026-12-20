from django.conf import settings
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import base36_to_int, urlsafe_base64_encode

from apps.core.email import send_email


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    key_salt = "tripwise.accounts.EmailVerificationTokenGenerator"

    def _make_hash_value(self, user, timestamp):
        return f"{user.pk}{user.email}{user.email_verified}{timestamp}"


class PasswordResetLinkTokenGenerator(PasswordResetTokenGenerator):
    """Single-use (the hash covers the password and last login, so it dies once either changes) and
    short-lived: valid for PASSWORD_RESET_LINK_TIMEOUT, not the 3-day verification window."""

    def check_token(self, user, token):
        if not super().check_token(user, token):
            return False
        try:
            ts = base36_to_int(token.split("-")[0])
        except ValueError:
            return False
        return self._num_seconds(self._now()) - ts <= settings.PASSWORD_RESET_LINK_TIMEOUT


email_verification_token = EmailVerificationTokenGenerator()
password_reset_token = PasswordResetLinkTokenGenerator()


def uid_for(user) -> str:
    return urlsafe_base64_encode(force_bytes(user.pk))


def human_duration(seconds: int) -> str:
    """e.g. 259200 -> "3 days", 3600 -> "1 hour"."""
    for unit, size in (("day", 86400), ("hour", 3600), ("minute", 60)):
        if seconds >= size:
            n = seconds // size
            return f"{n} {unit}{'' if n == 1 else 's'}"
    return f"{seconds} seconds"


def token_lifetime() -> str:
    return human_duration(settings.PASSWORD_RESET_TIMEOUT)


def end_sessions(user) -> None:
    """Sign the user out everywhere: blacklist every refresh token issued to them."""
    from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

    for token in OutstandingToken.objects.filter(user=user).exclude(blacklistedtoken__isnull=False):
        BlacklistedToken.objects.get_or_create(token=token)


def send_verification_email(user) -> bool:
    link = f"{settings.FRONTEND_URL}/verify-email?uid={uid_for(user)}&token={email_verification_token.make_token(user)}"
    return send_email(
        "verify_email", user.email,
        {"name": user.name, "email": user.email, "action_url": link, "action_label": "Confirm email address", "valid_for": token_lifetime()},
        subject="Confirm your TripWise AI email address",
    )


def send_password_reset_email(user) -> bool:
    link = f"{settings.FRONTEND_URL}/reset-password?uid={uid_for(user)}&token={password_reset_token.make_token(user)}"
    return send_email(
        "password_reset", user.email,
        {"name": user.name, "action_url": link, "action_label": "Choose a new password", "valid_for": human_duration(settings.PASSWORD_RESET_LINK_TIMEOUT)},
        subject="Reset your TripWise AI password",
    )


def send_password_changed_email(user, *, how: str = "") -> bool:
    """Security notice after any password change, with a way back in if it wasn't them."""
    when = timezone.localtime().strftime("%d %b %Y at %H:%M %Z").strip()
    return send_email(
        "password_changed", user.email,
        {"name": user.name, "email": user.email, "when": when, "how": how, "action_url": f"{settings.FRONTEND_URL}/forgot-password", "action_label": "Reset my password"},
        subject="Your TripWise AI password was changed",
    )
