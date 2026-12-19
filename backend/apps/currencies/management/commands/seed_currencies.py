from django.core.management.base import BaseCommand

from apps.currencies.models import Currency
from apps.currencies.providers import SampleRateProvider
from apps.currencies.services import store_snapshot

CURRENCIES = [
    ("SGD", "Singapore Dollar", "S$"),
    ("TWD", "New Taiwan Dollar", "NT$"),
    ("JPY", "Japanese Yen", "¥"),
    ("KRW", "South Korean Won", "₩"),
    ("MYR", "Malaysian Ringgit", "RM"),
    ("THB", "Thai Baht", "฿"),
    ("IDR", "Indonesian Rupiah", "Rp"),
    ("VND", "Vietnamese Dong", "₫"),
    ("PHP", "Philippine Peso", "₱"),
    ("HKD", "Hong Kong Dollar", "HK$"),
    ("CNY", "Chinese Yuan", "CN¥"),
    ("INR", "Indian Rupee", "₹"),
    ("AUD", "Australian Dollar", "A$"),
    ("NZD", "New Zealand Dollar", "NZ$"),
    ("USD", "US Dollar", "US$"),
    ("CAD", "Canadian Dollar", "C$"),
    ("EUR", "Euro", "€"),
    ("GBP", "British Pound", "£"),
    ("CHF", "Swiss Franc", "CHF"),
]


class Command(BaseCommand):
    help = "Create supported currencies and load clearly-labelled SAMPLE exchange rates."

    def handle(self, *args, **options):
        for code, name, symbol in CURRENCIES:
            Currency.objects.update_or_create(code=code, defaults={"name": name, "symbol": symbol, "is_active": True})
        count = store_snapshot(SampleRateProvider().fetch("USD"))
        self.stdout.write(self.style.SUCCESS(f"Seeded {len(CURRENCIES)} currencies and {count} SAMPLE rates."))
