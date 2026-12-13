import re

from django.db import migrations, models

OFFICE_FIELDS = {
    "PASSPORT_NUMBER": "Passport No.",
    "IC_OR_PASSPORT": "IC / Passport No.",
    "COUNTRY": "Country",
    "PROGRAMME_MODE": "Programme Mode",
    "FIELD_OF_RESEARCH": "Field of Research",
    "MODE_OF_STUDY": "Mode of Study",
}
SAMPLE_INTERNATIONAL = ("Confirmation Letter for Student Pass Renewal", "Visa Support Letter")
TAG_RE = re.compile(r"\{\{([A-Z_]+)\}\}")


def to_office_fields(apps, schema_editor):
    LetterTemplate = apps.get_model("letters", "LetterTemplate")
    LetterTemplate.objects.filter(audience="INTERNATIONAL").update(audience="CURRENT")
    for template in LetterTemplate.objects.all():
        used = list(dict.fromkeys(TAG_RE.findall(f"{template.content or ''}\n{template.content_ms or ''}")))
        fields = list(template.custom_fields or [])
        taken = {field.get("name") for field in fields}
        taken |= {question.get("name") for question in template.form_questions or [] if question.get("name")}
        added = [
            {"name": name, "label": OFFICE_FIELDS[name], "hint": ""}
            for name in used
            if name in OFFICE_FIELDS and name not in taken
        ]
        if added:
            template.custom_fields = fields + added
            template.save(update_fields=["custom_fields"])


def back_to_record_fields(apps, schema_editor):
    LetterTemplate = apps.get_model("letters", "LetterTemplate")
    for template in LetterTemplate.objects.all():
        fields = list(template.custom_fields or [])
        kept = [
            field for field in fields
            if not (field.get("name") in OFFICE_FIELDS and field.get("label") == OFFICE_FIELDS[field["name"]] and not field.get("hint"))
        ]
        if len(kept) != len(fields):
            template.custom_fields = kept
            template.save(update_fields=["custom_fields"])
    LetterTemplate.objects.filter(purpose="REQUEST", name__in=SAMPLE_INTERNATIONAL).update(audience="INTERNATIONAL")


class Migration(migrations.Migration):
    dependencies = [("letters", "0016_ic_or_passport_placeholder")]

    operations = [
        migrations.AlterField(
            model_name="lettertemplate",
            name="audience",
            field=models.CharField(
                choices=[("CURRENT", "Current students"), ("FINISHED", "Students who have finished their studies")],
                default="CURRENT",
                max_length=16,
            ),
        ),
        migrations.RunPython(to_office_fields, back_to_record_fields),
    ]
