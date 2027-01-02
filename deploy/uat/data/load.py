"""Fill an empty UAT database with the sample people and records used on Campus.

Trial run (saves nothing):  python load.py
Save it:                    python load.py --save
The sign-in details are printed once, after saving. See README.md for the full command.
"""
from contextlib import redirect_stdout
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path[:0] = [os.getcwd(), str(HERE.parents[1] / "campus")]
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import config.settings as config  # noqa: E402

config.EMAIL_BACKEND = config.REAL_EMAIL_BACKEND = "django.core.mail.backends.dummy.EmailBackend"
config.SECURE_SSL_REDIRECT = False
config.ALLOWED_HOSTS = ["testserver"]

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402
from django.core.files.storage import default_storage  # noqa: E402
from django.db import transaction  # noqa: E402
from django.test import override_settings  # noqa: E402

import fixtures  # noqa: E402
import migrate_presentation  # noqa: E402
import records  # noqa: E402
import students  # noqa: E402
from academics.models import AcademicSemester  # noqa: E402
from academics.operational_periods import assert_intake_allowed  # noqa: E402
from academics.services import current_effective_semester  # noqa: E402
from accounts.models import Student, User  # noqa: E402
from announcements.models import Announcement  # noqa: E402
from appointments.models import PanelAppointment, SupervisorApplication, SupervisorDocumentRequirement  # noqa: E402
from documents.models import Document, Submission  # noqa: E402
from faq.models import FaqDocument, FaqEntry  # noqa: E402
from marks.models import Rubric  # noqa: E402

STUDENT_DOMAIN = "siswa.um.uat"
STAFF_DOMAIN = "um.uat"


def say(*words):
    print(*words, file=sys.stderr)


def check_target():
    if settings.REGISTRY_STUDENT_EMAIL_DOMAIN != STUDENT_DOMAIN:
        raise SystemExit("This is not the UAT system. Nothing was changed.")
    User.objects.select_for_update().filter(role=User.TECHNICAL_ADMIN).order_by("pk").first()
    existing = (AcademicSemester, FaqEntry, FaqDocument, Document, Announcement, SupervisorDocumentRequirement, Rubric)
    if User.objects.exclude(role=User.TECHNICAL_ADMIN).exists() or any(m.objects.exists() for m in existing):
        raise SystemExit("This system already has accounts or records. Nothing was changed.")


def load():
    accounts = fixtures.seed(
        student_domain=STUDENT_DOMAIN, staff_domain=STAFF_DOMAIN,
        student_scenarios={number: "Supervisor and panel appointed" for number in students.PLAN},
    )
    semester = current_effective_semester()
    if (semester.academic_session, semester.term) != ("2026/2027", "SEMESTER_I"):
        raise SystemExit("This data is for Semester I 2026/2027 only. Nothing was changed.")
    office = User.objects.get(office_staff__staff_no=records.OFFICE)
    records.load_faq(office)
    records.load_files(office)
    students.load_students(semester)
    email = f"nur.roslan12@{STUDENT_DOMAIN}"
    migrate_presentation.migrate(student_email=email)
    student = Student.objects.select_related("user").get(user__email=email)
    window = assert_intake_allowed(semester=semester, activity="SUPERVISOR_APPLICATION",
                                   student=student, participant=student.user)
    if SupervisorApplication.objects.filter(student=student).exists():
        raise SystemExit("Nur must start without a supervisor application.")
    if len(accounts) != 38 or PanelAppointment.objects.count() != len(students.PLAN):
        raise SystemExit("Incomplete sample accounts or panel appointments.")
    if not SupervisorDocumentRequirement.objects.filter(code="research-proposal", is_active=True, is_required=True).exists():
        raise SystemExit("Missing Research Proposal requirement.")
    if Rubric.objects.count() != 2 or not all(r.is_ready and r.target_mark == 100 for r in Rubric.objects.all()):
        raise SystemExit("Check the two RP1 rubrics.")
    say(f"{semester.label} | Nur RP1 | applications until {window['closesAt']}")
    say("Research Proposal required | Supervisor and Panel rubrics ready (100 each)")
    # Mail to the sample addresses would only bounce. Activation and reset emails are still sent.
    User.objects.exclude(role=User.TECHNICAL_ADMIN).update(email_notifications=False)
    return accounts


def main(save):
    if save and sys.stdout.isatty():
        raise SystemExit("Redirect the account sheet to a private file.")
    # Never delete unrelated uploads made while the installer runs.
    written = []
    store = default_storage.save

    def track(*args, **kwargs):
        name = store(*args, **kwargs)
        written.append(name)
        return name

    try:
        with redirect_stdout(sys.stderr), patch.object(default_storage, "save", track), transaction.atomic():
            check_target()
            accounts = load()
            say("Accounts", len(accounts), "| students", Student.objects.count(),
                "| supervisor applications", SupervisorApplication.objects.count(),
                "| panel appointments", PanelAppointment.objects.count())
            say("FAQ questions", FaqEntry.objects.count(), "| FAQ documents", FaqDocument.objects.count(),
                "| files", Document.objects.count(), "| submissions", Submission.objects.count())
            if not save:
                transaction.set_rollback(True)
    except BaseException:
        if save:
            for name in written:
                default_storage.delete(name)
        raise
    if not save:
        say("Trial run only. Nothing was saved.")
        return
    say("Saved.")
    print("# UAT accounts\n\nSign in with the ID or the email.\n")
    print("| Name | Role | Programme or scenario | ID | Email | Password |")
    print("| --- | --- | --- | --- | --- | --- |")
    print("\n".join(accounts))


if __name__ == "__main__":
    if "--save" in sys.argv:
        main(True)
    else:
        with TemporaryDirectory() as trial, override_settings(MEDIA_ROOT=trial):
            main(False)
