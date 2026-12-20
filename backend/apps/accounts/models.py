import uuid

from django.contrib.auth.base_user import BaseUserManager
from django.contrib.auth.models import AbstractUser
from django.db import models

from apps.core.uploads import avatar_upload_path


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra):
        if not email:
            raise ValueError("An email address is required.")
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        extra.setdefault("email_verified", True)
        return self._create_user(email, password, **extra)


class User(AbstractUser):
    """Email-based user. ``username`` is removed; email is the login."""

    username = None
    email = models.EmailField("email address", unique=True)
    # Non-sequential identifier safe to show or share; the integer pk stays internal.
    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    display_name = models.CharField(max_length=80, blank=True)
    # False only for accounts created through Google until the person confirms what to be called.
    name_confirmed = models.BooleanField(default=True)
    email_verified = models.BooleanField(default=False)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    objects = UserManager()

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return self.email

    @property
    def name(self) -> str:
        return self.display_name or self.get_full_name() or self.email.split("@")[0]


class UserProfile(models.Model):
    """Per-user preferences and public profile details."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    home_currency = models.CharField(max_length=3, default="SGD")
    avatar = models.ImageField(upload_to=avatar_upload_path, null=True, blank=True)
    bio = models.CharField(max_length=280, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    timezone = models.CharField(max_length=64, default="Asia/Singapore")
    google_sub = models.CharField(max_length=255, blank=True, db_index=True, help_text="Google account subject ID, when linked.")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"Profile of {self.user}"
