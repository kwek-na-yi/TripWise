from django.urls import path

from . import views

urlpatterns = [
    path("trips/<int:trip_id>/itinerary/", views.ItineraryView.as_view(), name="itinerary"),
    path("trips/<int:trip_id>/itinerary/days/<int:pk>/", views.DayView.as_view(), name="itinerary-day"),
    path("trips/<int:trip_id>/itinerary/days/<int:pk>/reorder/", views.DayReorderView.as_view(), name="itinerary-day-reorder"),
    path("trips/<int:trip_id>/itinerary/days/<int:pk>/auto-schedule/", views.DayAutoScheduleView.as_view(), name="itinerary-day-auto"),
    path("trips/<int:trip_id>/itinerary/stops/", views.StopListView.as_view(), name="itinerary-stops"),
    path("trips/<int:trip_id>/itinerary/stops/<int:pk>/", views.StopDetailView.as_view(), name="itinerary-stop"),
    path("trips/<int:trip_id>/itinerary/stops/<int:pk>/move/", views.StopMoveView.as_view(), name="itinerary-stop-move"),
]
