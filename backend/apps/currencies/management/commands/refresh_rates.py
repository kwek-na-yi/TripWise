from django.core.management.base import BaseCommand

from apps.currencies.providers import get_provider
from apps.currencies.services import store_snapshot


class Command(BaseCommand):
    help = "Fetch rates from the configured EXCHANGE_RATE_PROVIDER and store them."

    def handle(self, *args, **options):
        provider = get_provider()
        count = store_snapshot(provider.fetch("USD"))
        label = "SAMPLE" if provider.is_sample else "live"
        self.stdout.write(self.style.SUCCESS(f"Stored {count} {label} rates from provider '{provider.name}'."))
