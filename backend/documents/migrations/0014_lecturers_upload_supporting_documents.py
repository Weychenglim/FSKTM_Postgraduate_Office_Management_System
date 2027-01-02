from django.db import migrations

CODE = "supporting-document"
LECTURER = "LECTURER"


def set_uploaders(apps, change):
    doc_type = apps.get_model("documents", "DocumentType").objects.filter(code=CODE).first()
    if doc_type:
        doc_type.uploaders = change([role for role in doc_type.uploaders or [] if role != LECTURER])
        doc_type.save(update_fields=["uploaders"])


def open_to_lecturers(apps, schema_editor):
    set_uploaders(apps, lambda others: [*others, LECTURER])


def close_to_lecturers(apps, schema_editor):
    set_uploaders(apps, lambda others: others)


class Migration(migrations.Migration):

    dependencies = [
        ("documents", "0013_fill_submission_entry_versions"),
    ]

    operations = [
        migrations.RunPython(open_to_lecturers, close_to_lecturers),
    ]
