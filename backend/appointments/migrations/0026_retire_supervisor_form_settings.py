"""Retire the editor while preserving existing snapshots and publication history."""
from django.conf import settings
from django.db import migrations, models
from django.db.models.deletion import DO_NOTHING


class Migration(migrations.Migration):
    dependencies = [("appointments", "0025_supervisor_period_and_publication_history")]

    operations = [
        # Archived rows must not constrain deletion of live accounts or periods.
        migrations.AlterField("supervisorformpin", "student", models.OneToOneField(
            "accounts.student", on_delete=DO_NOTHING, db_constraint=False)),
        migrations.AlterField("supervisorperiodform", "period", models.OneToOneField(
            "academics.operationalperiod", on_delete=DO_NOTHING, db_constraint=False)),
        migrations.AlterField("supervisorformpublication", "published_by", models.ForeignKey(
            settings.AUTH_USER_MODEL, on_delete=DO_NOTHING, db_constraint=False)),
        migrations.SeparateDatabaseAndState(state_operations=[
            migrations.RemoveField("supervisorapplication", "form_policy"),
            migrations.DeleteModel("SupervisorFormPin"),
            migrations.DeleteModel("SupervisorPeriodForm"),
            migrations.DeleteModel("SupervisorFormPublication"),
            migrations.DeleteModel("SupervisorFormSettings"),
        ]),
    ]
