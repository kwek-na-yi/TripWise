from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/locations", views.SavedLocationViewSet, basename="trip-location")

urlpatterns = router.urls
