from django.db import migrations

DROP = (
    "ALTER TABLE accounts_user "
    "DROP COLUMN IF EXISTS announcement_alerts, "
    "DROP COLUMN IF EXISTS weekly_summary"
)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0030_remove_senate_step"),
    ]

    operations = [
        migrations.RunSQL(DROP, migrations.RunSQL.noop),
    ]
