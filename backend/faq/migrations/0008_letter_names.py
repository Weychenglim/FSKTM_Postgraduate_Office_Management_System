from django.db import migrations

SWAPS = (
    ("a Student Confirmation Letter from the faculty", "a confirmation letter from the faculty"),
    ("Confirmation Letter for Student Pass Renewal", "Student Pass Renewal Letter"),
    ("Open **Letter Generation**", "Open **Letters**"),
    ("in Letter Generation", "in Letters"),
)


def use_letter_names(apps, schema_editor):
    database = schema_editor.connection.alias
    entries = apps.get_model("faq", "FaqEntry").objects.using(database)
    changes = apps.get_model("faq", "FaqChange").objects.using(database)
    for entry in entries.select_for_update().order_by("pk"):
        answer = entry.answer
        for old, new in SWAPS:
            answer = answer.replace(old, new)
        if answer != entry.answer:
            entry.answer = answer
            entry.save(using=database, update_fields=["answer", "updated_at"])
            changes.create(entry=entry, question=entry.question, action="EDITED", actor_name="System",
                           details={"fields": ["answer"], "source": "used the letter names students see in Letters"})


class Migration(migrations.Migration):
    dependencies = [("faq", "0007_merge_faq_updates")]
    operations = [migrations.RunPython(use_letter_names, migrations.RunPython.noop)]
