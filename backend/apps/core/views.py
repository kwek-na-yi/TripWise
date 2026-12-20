import posixpath

from django.conf import settings
from django.db import connection
from django.http import Http404
from django.utils import timezone
from django.views.static import serve
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response


@api_view(["GET"])
@permission_classes([AllowAny])
@throttle_classes([])
def health(request):
    db_ok = True
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except Exception:  # pragma: no cover - only hit when the DB is down
        db_ok = False
    # 503 when the database is unreachable, so container health checks and load balancers notice.
    return Response({"status": "ok" if db_ok else "degraded", "database": db_ok, "time": timezone.now()}, status=200 if db_ok else 503)


PUBLIC_MEDIA_FOLDERS = ("covers", "avatars")


def public_media(request, path: str):
    """Serve trip covers and avatars. The path is normalised before the folder check, so
    ``covers/../receipts/...`` can never reach private files such as receipts."""
    norm = posixpath.normpath(path.replace("\\", "/")).lstrip("/")
    parts = norm.split("/")
    if len(parts) < 2 or parts[0] not in PUBLIC_MEDIA_FOLDERS or ".." in parts:
        raise Http404("Not found.")
    return serve(request, norm, document_root=settings.MEDIA_ROOT)
