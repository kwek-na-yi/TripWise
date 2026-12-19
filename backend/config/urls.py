from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path

from apps.core.views import health, public_media

api_patterns = [
    path("health/", health, name="health"),
    path("auth/", include("apps.accounts.urls")),
    path("currencies/", include("apps.currencies.urls")),
    path("", include("apps.trips.urls")),
    path("", include("apps.locations.urls")),
    path("", include("apps.expenses.urls")),
    path("", include("apps.settlements.urls")),
    path("", include("apps.analytics.urls")),
    path("", include("apps.itinerary.urls")),
    path("", include("apps.restaurants.urls")),
    path("", include("apps.chat.urls")),
    path("", include("apps.notifications.urls")),
    path("", include("apps.ai.urls")),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include(api_patterns)),
]

if settings.SERVE_PUBLIC_MEDIA:
    # static() only works with DEBUG on, so the public folders get explicit routes.
    urlpatterns += [
        re_path(r"^media/(?P<path>.+)$", public_media),
    ]
