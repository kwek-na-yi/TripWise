from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/expenses", views.ExpenseViewSet, basename="trip-expense")
router.register(r"trips/(?P<trip_id>\d+)/spending-goals", views.SpendingGoalViewSet, basename="trip-spending-goal")

urlpatterns = router.urls
