from django.db import migrations


def clarify_questions(apps, schema_editor):
    database = schema_editor.connection.alias
    entries = apps.get_model("faq", "FaqEntry").objects.using(database)
    changes = apps.get_model("faq", "FaqChange").objects.using(database)
    corrections = (
        ("admission-offer-letter-categorized-2", ("Fees", "How much are the fees?"), "How much are the tuition fees?"),
        ("course-registration-categorized-5", ("When can I register?",), "When can I register for courses?"),
    )
    for source_ref, old_questions, question in corrections:
        entry = entries.select_for_update().filter(source_ref=source_ref, question__in=old_questions).first()
        if entry:
            entry.question = question
            entry.save(using=database, update_fields=["question", "updated_at"])
            changes.create(entry=entry, question=question, action="EDITED", actor_name="System",
                           details={"fields": ["question"], "source": "clarified the subject of the imported FAQ"})


class Migration(migrations.Migration):
    dependencies = [("faq", "0005_ai_replies")]
    operations = [migrations.RunPython(clarify_questions, migrations.RunPython.noop)]
