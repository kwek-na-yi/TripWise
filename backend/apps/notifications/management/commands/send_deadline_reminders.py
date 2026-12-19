from django.core.management.base import BaseCommand

from apps.notifications.services import deadline_reminders


class Command(BaseCommand):
    help = "Create payment due-soon / overdue reminders for every user (safe to run repeatedly, e.g. daily via cron)."

    def handle(self, *args, **options):
        self.stdout.write(self.style.SUCCESS(f"Created {deadline_reminders()} reminder(s)."))
