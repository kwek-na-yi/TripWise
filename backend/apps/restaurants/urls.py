from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/restaurants", views.RestaurantViewSet, basename="trip-restaurant")

urlpatterns = router.urls
