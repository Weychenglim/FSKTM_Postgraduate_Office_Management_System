from django.db import migrations, models

SAMPLE_NOTE = "Sample wording set up by the system. Replace it with the faculty's own letter."
OLD_PASS_NOTE = "EMGS / Immigration confirmation letter supporting a student pass (visa) renewal."

RENAMES = {
    "Supervisor Appointment Confirmation Letter": "Supervisor Appointment Letter",
    "Panel Appointment Confirmation Letter": "Panel Appointment Letter",
    "Supporting Supervisor Appointment Confirmation Letter": "Supporting Supervisor Appointment Letter",
    "Confirmation Letter for Student Pass Renewal": "Student Pass Renewal Letter",
}

AUTOMATIC_NOTES = {
    "SUPERVISOR_APPOINTMENT": "Sent to the student and the supervisor when a supervisor appointment is approved.",
    "PANEL_APPOINTMENT": "Sent to the student, the panel member and the supervisor when a panel appointment is approved.",
    "CO_SUPERVISOR_APPOINTMENT": "Sent to the student, the supporting supervisor and the supervisor when a supporting supervisor appointment is approved.",
}
PASS_NOTE = "For international students renewing their student pass with the Immigration Department (EMGS)."

REPLACED = ("Visa Support Letter", "Supervisor Confirmation Letter")

OLD_MODE = "PROGRAMME MODE: {{PROGRAMME_MODE}}"
NEW_MODE = "PROGRAMME MODE: Coursework"


def tidy(apps, schema_editor):
    LetterTemplate = apps.get_model("letters", "LetterTemplate")
    for old, new in RENAMES.items():
        LetterTemplate.objects.filter(name=old).update(name=new)
    for purpose, note in AUTOMATIC_NOTES.items():
        LetterTemplate.objects.filter(purpose=purpose, description=SAMPLE_NOTE).update(description=note)
    LetterTemplate.objects.filter(description=OLD_PASS_NOTE).update(description=PASS_NOTE)
    LetterTemplate.objects.filter(purpose="REQUEST", name__in=REPLACED, status="Active").update(status="Archived")
    for template in LetterTemplate.objects.filter(content__contains=OLD_MODE):
        template.content = template.content.replace(OLD_MODE, NEW_MODE)
        template.custom_fields = [field for field in template.custom_fields or [] if field.get("name") != "PROGRAMME_MODE"]
        template.save(update_fields=["content", "custom_fields"])


class Migration(migrations.Migration):

    dependencies = [
        ("letters", "0018_completion_letter_without_senate"),
    ]

    operations = [
        migrations.AlterField(
            model_name="lettertemplate",
            name="audience",
            field=models.CharField(choices=[("CURRENT", "Current students"), ("FINISHED", "Graduated students")], default="CURRENT", max_length=16),
        ),
        migrations.RunPython(tidy, migrations.RunPython.noop),
    ]
