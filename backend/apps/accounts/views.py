import json
import logging
import urllib.parse
import urllib.request

from django.conf import settings
from django.db import transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.exceptions import error_response

from .models import User
from .serializers import (
    ChangePasswordSerializer,
    GoogleAuthSerializer,
    LoginSerializer,
    MeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RegisterSerializer,
    UidTokenSerializer,
)
from .tokens import email_verification_token, password_reset_token, send_password_changed_email, send_password_reset_email, send_verification_email

logger = logging.getLogger(__name__)


def _set_refresh_cookie(response: Response, refresh: str) -> None:
    response.set_cookie(
        settings.JWT_REFRESH_COOKIE,
        refresh,
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
        httponly=True,
        secure=settings.JWT_COOKIE_SECURE,
        samesite=settings.JWT_COOKIE_SAMESITE,
        path=settings.JWT_REFRESH_COOKIE_PATH,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(settings.JWT_REFRESH_COOKIE, path=settings.JWT_REFRESH_COOKIE_PATH, samesite=settings.JWT_COOKIE_SAMESITE)


def issue_tokens(user, request, http_status=status.HTTP_200_OK) -> Response:
    refresh = RefreshToken.for_user(user)
    data = {"access": str(refresh.access_token), "user": MeSerializer(user, context={"request": request}).data}
    response = Response(data, status=http_status)
    _set_refresh_cookie(response, str(refresh))
    return response


def _user_from_uid(uid: str):
    try:
        return User.objects.get(pk=force_str(urlsafe_base64_decode(uid)))
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        return None


class AuthThrottleMixin:
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class RegisterView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        send_verification_email(user)
        return issue_tokens(user, request, status.HTTP_201_CREATED)


class LoginView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        return issue_tokens(serializer.validated_data["user"], request)


class RefreshView(APIView):
    """Exchange the refresh cookie (or a body ``refresh`` value) for a new access token."""

    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        token = request.COOKIES.get(settings.JWT_REFRESH_COOKIE) or request.data.get("refresh")
        if not token:
            return error_response("Not signed in.", "not_authenticated", status.HTTP_401_UNAUTHORIZED)
        serializer = TokenRefreshSerializer(data={"refresh": token})
        try:
            serializer.is_valid(raise_exception=True)
        except Exception:
            response = error_response("Your session has expired. Please sign in again.", "token_not_valid", status.HTTP_401_UNAUTHORIZED)
            _clear_refresh_cookie(response)
            return response
        data = serializer.validated_data
        response = Response({"access": data["access"]})
        if "refresh" in data:
            _set_refresh_cookie(response, data["refresh"])
        return response


class LogoutView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        token = request.COOKIES.get(settings.JWT_REFRESH_COOKIE) or request.data.get("refresh")
        if token:
            try:
                RefreshToken(token).blacklist()
            except TokenError:
                pass
        response = Response(status=status.HTTP_204_NO_CONTENT)
        _clear_refresh_cookie(response)
        return response


class MeView(APIView):
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        return Response(MeSerializer(request.user, context={"request": request}).data)

    def patch(self, request):
        data = request.data
        # Support multipart avatar uploads: flatten "profile.x" keys into a nested dict.
        if hasattr(data, "getlist") and any(k.startswith("profile.") for k in data.keys()):
            nested = {k: v for k, v in data.items() if not k.startswith("profile.")}
            nested["profile"] = {k.split(".", 1)[1]: v for k, v in data.items() if k.startswith("profile.")}
            data = nested
        serializer = MeSerializer(request.user, data=data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class ChangePasswordView(APIView):
    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        send_password_changed_email(request.user, how="from your account settings")
        return Response({"detail": "Password updated."})


class PasswordResetRequestView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data["email"].strip(), is_active=True).first()
        if user:
            send_password_reset_email(user)
        # Always succeed to avoid revealing which emails have accounts.
        return Response({"detail": "If an account exists for that email, a reset link has been sent."})


class PasswordResetConfirmView(AuthThrottleMixin, APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = _user_from_uid(serializer.validated_data["uid"])
        if not user or not password_reset_token.check_token(user, serializer.validated_data["token"]):
            return error_response("This reset link is invalid or has expired.", "invalid_token")
        from django.contrib.auth import password_validation

        try:
            password_validation.validate_password(serializer.validated_data["new_password"], user)
        except Exception as exc:  # django ValidationError -> envelope
            return error_response(" ".join(getattr(exc, "messages", [str(exc)])), "validation_error", details={"new_password": getattr(exc, "messages", [])})
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        send_password_changed_email(user, how="using a password reset link")
        return Response({"detail": "Your password has been reset. You can now sign in."})


class VerifyEmailView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        serializer = UidTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = _user_from_uid(serializer.validated_data["uid"])
        if not user:
            return error_response("This verification link is invalid.", "invalid_token")
        if user.email_verified:
            return Response({"detail": "Email already verified."})
        if not email_verification_token.check_token(user, serializer.validated_data["token"]):
            return error_response("This verification link is invalid or has expired.", "invalid_token")
        user.email_verified = True
        user.save(update_fields=["email_verified"])
        return Response({"detail": "Email verified. Thank you!"})


class ResendVerificationView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        if request.user.email_verified:
            return Response({"detail": "Email already verified."})
        send_verification_email(request.user)
        return Response({"detail": "Verification email sent."})


class GoogleAuthView(AuthThrottleMixin, APIView):
    """Sign in with a Google ID token.

    Disabled (HTTP 501) until ``GOOGLE_OAUTH_CLIENT_ID`` is configured. The
    token is verified against Google's tokeninfo endpoint and its audience
    must match our client ID.
    """

    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def get(self, request):
        return Response({"enabled": bool(settings.GOOGLE_OAUTH_CLIENT_ID), "client_id": settings.GOOGLE_OAUTH_CLIENT_ID or None})

    def post(self, request):
        if not settings.GOOGLE_OAUTH_CLIENT_ID:
            return error_response("Google sign-in is not configured yet.", "not_configured", status.HTTP_501_NOT_IMPLEMENTED)
        serializer = GoogleAuthSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        claims = self._verify(serializer.validated_data["credential"])
        if not claims:
            return error_response("Google sign-in failed. Please try again.", "invalid_token", status.HTTP_401_UNAUTHORIZED)
        with transaction.atomic():
            email = claims["email"].lower()
            user = User.objects.filter(email__iexact=email).first()
            if user is None:
                user = User.objects.create_user(email=email, password=None, display_name=claims.get("name", "")[:80], email_verified=True)
                user.set_unusable_password()
                user.save()
            profile = user.profile
            if profile.google_sub and profile.google_sub != claims["sub"]:
                return error_response("This email is linked to a different Google account.", "account_conflict", status.HTTP_409_CONFLICT)
            profile.google_sub = claims["sub"]
            profile.save(update_fields=["google_sub"])
            if not user.email_verified:
                user.email_verified = True
                user.save(update_fields=["email_verified"])
        return issue_tokens(user, request)

    def _verify(self, credential: str):
        url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({"id_token": credential})
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:  # noqa: S310 - fixed https URL
                claims = json.loads(resp.read())
        except Exception:
            logger.warning("Google token verification failed", exc_info=True)
            return None
        if claims.get("aud") != settings.GOOGLE_OAUTH_CLIENT_ID or claims.get("email_verified") not in ("true", True):
            return None
        if claims.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
            return None
        return claims
