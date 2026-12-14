import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0011_submission_instructions_and_opening"),
    ]

    operations = [
        migrations.AddField(
            model_name="submissionentry",
            name="version",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="submission_entries",
                to="documents.documentversion",
            ),
        ),
    ]
