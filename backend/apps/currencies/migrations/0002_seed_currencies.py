from decimal import Decimal

from django.db import migrations


def seed(apps, schema_editor):
    from apps.currencies.management.commands.seed_currencies import CURRENCIES
    from apps.currencies.providers import SAMPLE_AS_OF, SAMPLE_USD_RATES

    Currency = apps.get_model("currencies", "Currency")
    CurrencyRate = apps.get_model("currencies", "CurrencyRate")
    for code, name, symbol in CURRENCIES:
        Currency.objects.update_or_create(code=code, defaults={"name": name, "symbol": symbol, "is_active": True})
    CurrencyRate.objects.filter(source="SAMPLE").delete()
    CurrencyRate.objects.bulk_create(
        [
            CurrencyRate(base_id="USD", quote_id=code, rate=Decimal(rate), source="SAMPLE", provider="sample", as_of=SAMPLE_AS_OF)
            for code, rate in SAMPLE_USD_RATES.items()
            if code != "USD"
        ]
    )


class Migration(migrations.Migration):
    dependencies = [("currencies", "0001_initial")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
