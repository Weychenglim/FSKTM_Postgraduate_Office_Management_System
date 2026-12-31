"""Fill an empty UAT database with the sample people and records used on Campus.

Trial run (saves nothing):  python load.py
Save it:                    python load.py --save
The sign-in details are printed once, after saving. See README.md for the full command.
"""
from contextlib import redirect_stdout
import os
from pathlib import Path
import sys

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
from django.db import transaction  # noqa: E402

import fixtures  # noqa: E402
import migrate_presentation  # noqa: E402
import records  # noqa: E402
import students  # noqa: E402
from academics.models import AcademicSemester  # noqa: E402
from academics.services import current_effective_semester  # noqa: E402
from accounts.models import Student, User  # noqa: E402
from appointments.models import PanelAppointment, SupervisorApplication  # noqa: E402
from documents.models import Document, Submission  # noqa: E402
from faq.models import FaqDocument, FaqEntry  # noqa: E402

STUDENT_DOMAIN = "siswa.um.uat"
STAFF_DOMAIN = "um.uat"


def say(*words):
    print(*words, file=sys.stderr)


def check_target():
    if settings.REGISTRY_STUDENT_EMAIL_DOMAIN != STUDENT_DOMAIN:
        raise SystemExit("This is not the UAT system. Nothing was changed.")
    if (User.objects.exclude(role=User.TECHNICAL_ADMIN).exists() or AcademicSemester.objects.exists()
            or FaqEntry.objects.exists() or Document.objects.exists()):
        raise SystemExit("This system already has accounts or records. Nothing was changed.")


def load():
    accounts = fixtures.seed(student_domain=STUDENT_DOMAIN, staff_domain=STAFF_DOMAIN)
    semester = current_effective_semester()
    if (semester.academic_session, semester.term) != ("2026/2027", "SEMESTER_I"):
        raise SystemExit("This data is for Semester I 2026/2027 only. Nothing was changed.")
    office = User.objects.get(office_staff__staff_no=records.OFFICE)
    records.load_faq(office)
    records.load_files(office)
    students.load_students(semester)
    migrate_presentation.STUDENT_EMAIL = f"nur.roslan12@{STUDENT_DOMAIN}"
    migrate_presentation.migrate()
    # Mail to the sample addresses would only bounce. Activation and reset emails are still sent.
    User.objects.exclude(role=User.TECHNICAL_ADMIN).update(email_notifications=False)
    return accounts


def main(save):
    check_target()
    media = Path(settings.MEDIA_ROOT)
    before = {p for p in media.rglob("*") if p.is_file()}
    try:
        with redirect_stdout(sys.stderr), transaction.atomic():
            accounts = load()
            say("Accounts", len(accounts), "| students", Student.objects.count(),
                "| supervisor applications", SupervisorApplication.objects.count(),
                "| panel appointments", PanelAppointment.objects.count())
            say("FAQ questions", FaqEntry.objects.count(), "| FAQ documents", FaqDocument.objects.count(),
                "| files", Document.objects.count(), "| submissions", Submission.objects.count())
            if not save:
                transaction.set_rollback(True)
    except BaseException:
        remove_new_files(media, before)
        raise
    if not save:
        remove_new_files(media, before)
        say("Trial run only. Nothing was saved.")
        return
    say("Saved.")
    print("# UAT accounts\n\nSign in with the ID or the email.\n")
    print("| Name | Role | Programme or scenario | ID | Email | Password |")
    print("| --- | --- | --- | --- | --- | --- |")
    print("\n".join(accounts))


def remove_new_files(media, before):
    for path in {p for p in media.rglob("*") if p.is_file()} - before:
        path.unlink()


if __name__ == "__main__":
    main("--save" in sys.argv)
