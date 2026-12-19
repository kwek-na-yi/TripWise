from django.conf import settings
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core.mail import send_mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    key_salt = "tripwise.accounts.EmailVerificationTokenGenerator"

    def _make_hash_value(self, user, timestamp):
        return f"{user.pk}{user.email}{user.email_verified}{timestamp}"


email_verification_token = EmailVerificationTokenGenerator()
password_reset_token = PasswordResetTokenGenerator()


def uid_for(user) -> str:
    return urlsafe_base64_encode(force_bytes(user.pk))


def send_verification_email(user) -> str:
    link = f"{settings.FRONTEND_URL}/verify-email?uid={uid_for(user)}&token={email_verification_token.make_token(user)}"
    send_mail(
        subject="Verify your TripWise AI email",
        message=f"Hi {user.name},\n\nConfirm your email address to finish setting up TripWise AI:\n{link}\n\nIf you didn't create an account, you can ignore this email.",
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=True,
    )
    return link


def send_password_reset_email(user) -> str:
    link = f"{settings.FRONTEND_URL}/reset-password?uid={uid_for(user)}&token={password_reset_token.make_token(user)}"
    send_mail(
        subject="Reset your TripWise AI password",
        message=f"Hi {user.name},\n\nUse this link to choose a new password (valid for a limited time):\n{link}\n\nIf you didn't request this, you can ignore this email.",
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=True,
    )
    return link
