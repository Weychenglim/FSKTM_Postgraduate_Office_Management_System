from django.db import migrations

OLD_ENDING = (
    "\n\nThe final Senate approval is pending formal conferral at the upcoming "
    "university graduation ceremony."
)


def drop_sentence(apps, schema_editor):
    LetterTemplate = apps.get_model("letters", "LetterTemplate")
    for template in LetterTemplate.objects.filter(content__contains=OLD_ENDING):
        template.content = template.content.replace(OLD_ENDING, "")
        template.save(update_fields=["content"])


class Migration(migrations.Migration):

    dependencies = [
        ("letters", "0017_office_fills_identity_fields"),
    ]

    operations = [
        migrations.RunPython(drop_sentence, migrations.RunPython.noop),
    ]
