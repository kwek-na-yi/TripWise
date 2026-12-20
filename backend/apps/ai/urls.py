from django.urls import path

from . import views

urlpatterns = [
    path("trips/<int:trip_id>/ai/status/", views.StatusView.as_view(), name="ai-status"),
    path("trips/<int:trip_id>/ai/context/", views.ContextView.as_view(), name="ai-context"),
    path("trips/<int:trip_id>/ai/conversations/", views.ConversationListView.as_view(), name="ai-conversations"),
    path("trips/<int:trip_id>/ai/conversations/<int:pk>/", views.ConversationDetailView.as_view(), name="ai-conversation"),
    path("trips/<int:trip_id>/ai/conversations/<int:pk>/messages/", views.MessageView.as_view(), name="ai-messages"),
    path("trips/<int:trip_id>/ai/plans/", views.PlanListView.as_view(), name="ai-plans"),
    path("trips/<int:trip_id>/ai/plans/<int:pk>/", views.PlanDetailView.as_view(), name="ai-plan"),
    path("trips/<int:trip_id>/ai/plans/<int:pk>/refine/", views.PlanRefineView.as_view(), name="ai-plan-refine"),
    path("trips/<int:trip_id>/ai/plans/<int:pk>/undo/", views.PlanUndoView.as_view(), name="ai-plan-undo"),
    path("trips/<int:trip_id>/ai/plans/<int:pk>/apply/", views.PlanApplyView.as_view(), name="ai-plan-apply"),
    path("trips/<int:trip_id>/ai/trip-plans/", views.TripPlanView.as_view(), name="ai-trip-plans"),
    path("trips/<int:trip_id>/ai/trip-plans/<str:batch>/", views.TripPlanDetailView.as_view(), name="ai-trip-plan"),
    path("trips/<int:trip_id>/ai/recommend/", views.RecommendView.as_view(), name="ai-recommend"),
    path("trips/<int:trip_id>/ai/ideas/save/", views.IdeaSaveView.as_view(), name="ai-idea-save"),
]
