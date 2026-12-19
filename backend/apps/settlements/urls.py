from django.urls import path
from rest_framework.routers import SimpleRouter

from . import views

router = SimpleRouter()
router.register(r"trips/(?P<trip_id>\d+)/reimbursements", views.ReimbursementViewSet, basename="trip-reimbursement")

urlpatterns = [
    path("trips/<int:trip_id>/settlements/", views.BalancesView.as_view(), name="trip-settlements"),
    *router.urls,
]
