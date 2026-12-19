from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/locations", views.SavedLocationViewSet, basename="trip-location")

urlpatterns = [
    path("places/search/", views.PlaceSearchView.as_view(), name="places-search"),
    path("trips/<int:trip_id>/map/status/", views.MapStatusView.as_view(), name="trip-map-status"),
    path("trips/<int:trip_id>/places/search/", views.TripPlaceSearchView.as_view(), name="trip-places-search"),
    path("trips/<int:trip_id>/map/days/<int:pk>/route/", views.DayRouteView.as_view(), name="trip-day-route"),
    path("trips/<int:trip_id>/weather/", views.TripWeatherView.as_view(), name="trip-weather"),
    *router.urls,
]
