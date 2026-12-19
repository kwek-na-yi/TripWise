from django.urls import path

from . import views

urlpatterns = [
    path("overview/", views.OverviewView.as_view(), name="overview"),
    path("trips/<int:trip_id>/analytics/", views.TripAnalyticsView.as_view(), name="trip-analytics"),
]
