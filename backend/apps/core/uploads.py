"""Secure upload validation.

Files are validated by extension, declared size, *and* magic bytes so that a
renamed executable cannot be stored as a "receipt".
"""

from __future__ import annotations

import os
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError

SIGNATURES: dict[str, list[bytes]] = {
    ".jpg": [b"\xff\xd8\xff"],
    ".jpeg": [b"\xff\xd8\xff"],
    ".png": [b"\x89PNG\r\n\x1a\n"],
    ".webp": [b"RIFF"],
    ".gif": [b"GIF87a", b"GIF89a"],
    ".pdf": [b"%PDF-"],
}

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
RECEIPT_EXTENSIONS = IMAGE_EXTENSIONS | {".pdf"}


def _validate(file, allowed: set[str]) -> None:
    ext = os.path.splitext(file.name)[1].lower()
    if ext not in allowed:
        raise ValidationError(f"Unsupported file type '{ext or 'unknown'}'. Allowed: {', '.join(sorted(allowed))}.")
    if file.size > settings.MAX_UPLOAD_SIZE:
        raise ValidationError(f"File is too large. Maximum size is {settings.MAX_UPLOAD_SIZE // (1024 * 1024)} MB.")
    head = file.read(16)
    file.seek(0)
    if not any(head.startswith(sig) for sig in SIGNATURES[ext]):
        raise ValidationError("File content does not match its extension.")
    if ext == ".webp" and head[8:12] != b"WEBP":
        raise ValidationError("File content does not match its extension.")


def validate_image(file) -> None:
    _validate(file, IMAGE_EXTENSIONS)


def validate_receipt(file) -> None:
    _validate(file, RECEIPT_EXTENSIONS)


def receipt_upload_path(instance, filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    return f"receipts/{uuid.uuid4().hex}{ext}"


def cover_upload_path(instance, filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    return f"covers/{uuid.uuid4().hex}{ext}"


def avatar_upload_path(instance, filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    return f"avatars/{uuid.uuid4().hex}{ext}"
