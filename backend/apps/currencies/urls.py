from django.urls import path

from . import views

urlpatterns = [
    path("", views.CurrencyListView.as_view(), name="currency-list"),
    path("convert/", views.ConvertView.as_view(), name="currency-convert"),
    path("rate/", views.RateView.as_view(), name="currency-rate"),
    path("rates/", views.RatesView.as_view(), name="currency-rates"),
    path("overrides/", views.OverrideListView.as_view(), name="currency-overrides"),
    path("overrides/<int:pk>/", views.OverrideDetailView.as_view(), name="currency-override-detail"),
]
