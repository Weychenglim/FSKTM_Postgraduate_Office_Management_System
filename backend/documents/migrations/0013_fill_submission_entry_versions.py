from datetime import timedelta

from django.db import migrations

# The time sent is taken just before the file is stored.
STORED_WITHIN = timedelta(seconds=10)


def version_sent(entry, versions):
    """The one version that can be what was sent, or None when more than one could be."""
    if len(versions) == 1:
        return versions[0]
    stored_then = [
        version for version in versions
        if timedelta(0) <= version.uploaded_at - entry.last_sent_at <= STORED_WITHIN
    ]
    return stored_then[0] if len(stored_then) == 1 else None


def fill_versions(apps, schema_editor):
    entries = apps.get_model("documents", "SubmissionEntry").objects
    versions = apps.get_model("documents", "DocumentVersion").objects
    for entry in entries.filter(version__isnull=True):
        entry.version = version_sent(entry, list(versions.filter(document_id=entry.document_id)))
        if entry.version:
            entry.save(update_fields=["version"])


class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0012_submission_entry_version"),
    ]

    operations = [
        migrations.RunPython(fill_versions, migrations.RunPython.noop),
    ]
