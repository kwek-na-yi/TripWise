from django.urls import path

from . import views

urlpatterns = [
    path("trips/<int:trip_id>/ai/status/", views.StatusView.as_view(), name="ai-status"),
    path("trips/<int:trip_id>/ai/context/", views.ContextView.as_view(), name="ai-context"),
    path("trips/<int:trip_id>/ai/conversations/", views.ConversationListView.as_view(), name="ai-conversations"),
    path("trips/<int:trip_id>/ai/conversations/<int:pk>/", views.ConversationDetailView.as_view(), name="ai-conversation"),
    path("trips/<int:trip_id>/ai/conversations/<int:pk>/messages/", views.MessageView.as_view(), name="ai-messages"),
]
