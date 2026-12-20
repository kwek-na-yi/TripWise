from django.urls import include, path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter(trailing_slash=True)
router.register("trips", views.TripViewSet, basename="trip")

trip_router = SimpleRouter(trailing_slash=True)
trip_router.register("members", views.MemberViewSet, basename="trip-member")
trip_router.register("invitations", views.TripInvitationViewSet, basename="trip-invitation")

urlpatterns = [
    path("invitations/", views.MyInvitationsView.as_view(), name="my-invitations"),
    path("invitations/<uuid:token>/", views.InvitationByTokenView.as_view(), name="invitation-by-token"),
    path("trips/<int:trip_id>/activity/", views.ActivityView.as_view(), name="trip-activity"),
    path("trips/cover-photos/", views.TripCoverPhotosView.as_view(), name="trip-cover-photos"),
    path("trips/<int:trip_id>/", include(trip_router.urls)),
    path("", include(router.urls)),
]
