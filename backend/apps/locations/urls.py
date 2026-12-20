from django.urls import path
from rest_framework.routers import SimpleRouter

from . import board, views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/locations", views.SavedLocationViewSet, basename="trip-location")

urlpatterns = [
    path("places/search/", views.PlaceSearchView.as_view(), name="places-search"),
    path("destinations/lookup/", views.DestinationLookupView.as_view(), name="destination-lookup"),
    path("trips/<int:trip_id>/map/status/", views.MapStatusView.as_view(), name="trip-map-status"),
    path("trips/<int:trip_id>/places/search/", views.TripPlaceSearchView.as_view(), name="trip-places-search"),
    path("trips/<int:trip_id>/map/days/<int:pk>/route/", views.DayRouteView.as_view(), name="trip-day-route"),
    path("trips/<int:trip_id>/map/legs/compare/", views.LegCompareView.as_view(), name="trip-leg-compare"),
    path("trips/<int:trip_id>/weather/", views.TripWeatherView.as_view(), name="trip-weather"),
    path("trips/<int:trip_id>/locations/photos/", views.PlacePhotosView.as_view(), name="trip-location-photos"),
    path("trips/<int:trip_id>/board/", board.BoardView.as_view(), name="trip-board"),
    path("trips/<int:trip_id>/locations/<int:pk>/keen/", board.KeenView.as_view(), name="trip-location-keen"),
    path("trips/<int:trip_id>/locations/<int:pk>/comments/", board.CommentsView.as_view(), name="trip-location-comments"),
    path("trips/<int:trip_id>/locations/<int:pk>/comments/<int:comment_id>/", board.CommentDetailView.as_view(), name="trip-location-comment"),
    *router.urls,
]
