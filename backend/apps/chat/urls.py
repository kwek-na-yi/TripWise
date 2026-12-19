from django.urls import path

from . import views

urlpatterns = [
    path("trips/<int:trip_id>/chat/messages/", views.MessagesView.as_view(), name="chat-messages"),
    path("trips/<int:trip_id>/chat/messages/<int:pk>/", views.MessageDetailView.as_view(), name="chat-message"),
    path("trips/<int:trip_id>/chat/read/", views.ReadView.as_view(), name="chat-read"),
]
