from django.core.management.base import BaseCommand

from maintenance import state
from marks.services import ensure_active_period_tasks


class Command(BaseCommand):
    help = "Create missing eligible assignments for open Marks periods. Safe to run repeatedly."

    def handle(self, *args, **options):
        if state.is_on():
            self.stdout.write("Skipped evaluation task generation during maintenance.")
            return
        created = ensure_active_period_tasks()
        self.stdout.write(f"Created {created} missing evaluation tasks.")
