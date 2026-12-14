import shutil
import tempfile
from datetime import timedelta
from unittest import mock

from django.apps import apps
from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import models
from django.db.models.functions import Cast
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import (
    AccountChange,
    Lecturer,
    ParticipantLifecycleAudit,
    RetentionRemoval,
    Student,
    StudentRegistry,
    User,
)
from accounts import retention
from accounts.retention import REMOVED_NAME
from announcements.models import Announcement, Notification
from appointments.models import (
    SupervisorApplication,
    SupervisorApplicationDocument,
    SupervisorApplicationDraft,
    SupervisorAppointment,
)
from documents.models import Document, DocumentStudent, DocumentType, DocumentVersion
from letters.models import GeneratedLetter, LetterPurpose

MEDIA = tempfile.mkdtemp(prefix="retention-test-")


def leftovers(*values):
    """Every saved text or snapshot that still holds one of ``values``."""
    found = []
    for model in apps.get_models():
        meta = model._meta
        if meta.proxy or not meta.managed or meta.app_label == "token_blacklist":
            continue
        for field in meta.concrete_fields:
            if not isinstance(field, (models.CharField, models.TextField, models.JSONField)):
                continue
            rows, lookup = model._base_manager.all(), field.attname
            if isinstance(field, models.JSONField):
                rows, lookup = rows.annotate(as_text=Cast(field.attname, models.TextField())), "as_text"
            for value in values:
                if rows.filter(**{f"{lookup}__icontains": value}).exists():
                    found.append((meta.label, field.name, value))
    return found


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"], MEDIA_ROOT=MEDIA)
class RetentionRemovalTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        lecturer = User.objects.create_user(email="lecturer@example.test", password="pw", full_name="Lecturer Farid", role=User.Role.LECTURER)
        cls.lecturer = Lecturer.objects.create(user=lecturer, staff_no="L900", department="Computing")
        cls.doc_type = DocumentType.objects.create(code="retention-test", label="Retention test file")

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.client.force_authenticate(self.office)

    def student(self, matric, name, *, years_ago=9, status=Student.Status.WITHDRAWN, phone="", ic="", address=""):
        user = User.objects.create_user(email=f"{matric.lower()}@example.test", password="pw", full_name=name, role=User.Role.STUDENT, phone=phone)
        student = Student.objects.create(
            user=user, matric_no=matric, programme="Master of Data Science", intake_semester="2016/2017 Semester I",
            status=status, status_reason=f"{name} asked to leave", status_changed_at=timezone.now() - timedelta(days=366 * years_ago),
        )
        StudentRegistry.objects.create(student=student, ic_number=ic, address=address)
        return student

    def document(self, title, students, uploaded_by):
        document = Document.objects.create(doc_type=self.doc_type, title=title, uploaded_by=uploaded_by, uploader_role="STUDENT")
        version = DocumentVersion(
            document=document, number=1, original_name=f"{title}.pdf", content_type="application/pdf",
            kind="PDF", size=3, sha256="0" * 64, uploaded_by=uploaded_by,
        )
        version.file.save(f"{title}.pdf", ContentFile(b"pdf"), save=False)
        version.save()
        for student in students:
            DocumentStudent.objects.create(document=document, student=student)
        return document, version.file.name

    def remove(self, *matrics, reference="UM/ARKIB/2034/12"):
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post("/api/registry/retention/remove/", {"reference": reference, "students": list(matrics)}, format="json")

    def test_removal_leaves_no_trace_and_keeps_the_academic_record(self):
        amir = self.student("RR1001", "Amir Hakim Rahman", phone="0123456789", ic="990101-14-5678", address="12 Jalan Mawar, Petaling Jaya")
        siti = self.student("RR2002", "Siti Aminah Yusof", status=Student.Status.ACTIVE)
        lecturer = self.lecturer.user
        refresh = RefreshToken.for_user(amir.user)

        Notification.objects.create(recipient=amir.user, title="Your letter is ready")
        Notification.objects.create(recipient=lecturer, title="New file", message="Amir Hakim Rahman (RR1001) uploaded a file.", record_id="RR1001")
        GeneratedLetter.objects.create(student=amir, template_name="Confirmation", content="This confirms AMIR HAKIM RAHMAN, IC 990101-14-5678.", student_data={"name": "Amir Hakim Rahman"})
        appointment_letter = GeneratedLetter.objects.create(
            student=amir, template_name="Supervisor appointment", purpose=LetterPurpose.SUPERVISOR_APPOINTMENT,
            content="Supervisor for Amir Hakim Rahman (RR1001).", student_data={"name": "Amir Hakim Rahman", "matric": "RR1001", "email": "rr1001@example.test"},
        )
        application = SupervisorApplication.objects.create(
            student=amir, proposed_supervisor=lecturer, research_title="Graph models for flood risk",
            research_abstract="Flood risk.", status=SupervisorApplication.Status.APPROVED,
            section_a={
                "version": 1,
                "studentParticulars": {
                    "name": "Amir Hakim Rahman", "studentId": "RR1001", "programme": "Master of Data Science", "semester": "",
                    "identityNumber": "990101-14-5678", "identityType": "NRIC", "email": "rr1001@example.test",
                    "phone": "0123456789", "address": "12 Jalan Mawar, Petaling Jaya",
                },
                "courseResults": [{"courseName": "Machine Learning", "courseCode": "WQF7001", "semesterSession": "2016/2017", "grade": "A"}],
            },
        )
        upload = SupervisorApplicationDocument(application=application, name="Amir Hakim Rahman proposal.pdf", category="proposal")
        upload.file.save("proposal.pdf", ContentFile(b"pdf"), save=False)
        upload.save()
        upload_file = upload.file.name
        SupervisorApplicationDraft.objects.create(student=amir, content={"title": "Amir's draft"})
        appointment = SupervisorAppointment.objects.create(application=application, student=amir, supervisor=lecturer, approved_by=self.office)
        own, own_file = self.document("Amir Hakim Rahman RP1 report", [amir], amir.user)
        shared, shared_file = self.document("Group seminar", [amir, siti], lecturer)
        ParticipantLifecycleAudit.objects.create(
            student=amir, actor=self.office, previous_status="Active", new_status="Withdrawn",
            reason="Amir Hakim Rahman withdrew.", affected_records={"student": "RR1001"},
        )
        AccountChange.objects.create(account=amir.user, account_name="Amir Hakim Rahman", account_email="rr1001@example.test", action=AccountChange.Action.LINK_SENT)
        LogEntry.objects.create(
            user=self.office, content_type=ContentType.objects.get_for_model(Student), object_id=str(amir.pk),
            object_repr=str(amir), action_flag=CHANGE, change_message="Phone 0123456789",
        )
        announcement = Announcement.objects.create(title="Seminar", target_students=["RR1001", "RR2002"])
        traces = ("Amir Hakim", "RR1001", "rr1001@example.test", "0123456789", "990101-14-5678", "Jalan Mawar")
        before = {(label, field) for label, field, _ in leftovers(*traces)}
        self.assertLessEqual(
            {
                ("accounts.User", "full_name"), ("accounts.Student", "matric_no"), ("accounts.StudentRegistry", "ic_number"),
                ("appointments.SupervisorApplication", "section_a"), ("appointments.SupervisorApplicationDocument", "name"),
                ("documents.Document", "title"), ("letters.GeneratedLetter", "content"), ("announcements.Notification", "message"),
                ("announcements.Announcement", "target_students"), ("admin.LogEntry", "object_repr"), ("accounts.AccountChange", "account_email"),
            },
            before,
        )

        response = self.remove("RR1001")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {"removed": 1, "failed": []})

        self.assertEqual(leftovers(*traces), [])

        amir.refresh_from_db()
        amir.user.refresh_from_db()
        number = f"REMOVED-{amir.pk}"
        self.assertEqual((amir.matric_no, amir.user.full_name, amir.status), (number, REMOVED_NAME, Student.Status.WITHDRAWN))
        self.assertEqual(amir.data_removed_on, timezone.localdate())
        self.assertFalse(amir.user.is_active)
        self.assertFalse(amir.user.has_usable_password())
        self.assertTrue(BlacklistedToken.objects.filter(token__jti=refresh["jti"]).exists())
        self.assertEqual(StudentRegistry.objects.filter(student=amir, ic_number="", address="").count(), 1)

        self.assertFalse(Notification.objects.filter(recipient=amir.user).exists())
        self.assertEqual(list(GeneratedLetter.objects.filter(student=amir).values_list("pk", flat=True)), [appointment_letter.pk])
        self.assertFalse(SupervisorApplicationDraft.objects.filter(student=amir).exists())
        self.assertTrue(SupervisorAppointment.objects.filter(pk=appointment.pk, student=amir).exists())
        application.refresh_from_db()
        self.assertEqual(application.research_title, "Graph models for flood risk")
        self.assertEqual(application.section_a["courseResults"][0]["courseCode"], "WQF7001")
        self.assertEqual(application.section_a["studentParticulars"]["identityType"], "")
        self.assertFalse(SupervisorApplicationDocument.objects.get(pk=upload.pk).file)
        self.assertFalse(default_storage.exists(upload_file))

        self.assertFalse(Document.objects.filter(pk=own.pk).exists())
        self.assertFalse(default_storage.exists(own_file))
        self.assertEqual(list(shared.students.values_list("matric_no", flat=True)), ["RR2002"])
        self.assertTrue(default_storage.exists(shared_file))
        announcement.refresh_from_db()
        self.assertEqual(announcement.target_students, [number, "RR2002"])
        self.assertEqual(User.objects.get(pk=siti.user_id).full_name, "Siti Aminah Yusof")

        listed = self.client.get("/api/registry/students/").data
        self.assertEqual([row["id"] for row in listed], ["RR2002"])
        opened = self.client.get(f"/api/registry/students/{number}/")
        self.assertEqual((opened.status_code, opened.data), (404, {"error": "This student's data has been removed.", "removed": True}))
        self.assertEqual(self.client.get("/api/registry/students/RR1001/").status_code, 404)

        log = RetentionRemoval.objects.get()
        self.assertEqual((log.reference, log.records, log.removed_by_id), ("UM/ARKIB/2034/12", [number], self.office.pk))
        page = self.client.get("/api/registry/retention/").data
        self.assertEqual(page["due"], [])
        self.assertEqual(
            [(row["reference"], row["count"], row["by"]) for row in page["removals"]],
            [("UM/ARKIB/2034/12", 1, "Office Person")],
        )

    def test_a_shared_name_is_only_changed_where_it_is_this_student(self):
        leaving = self.student("RR3003", "Nur Aisyah Ahmad")
        staying = self.student("RR4004", "Nur Aisyah Ahmad", status=Student.Status.ACTIVE)
        lecturer = self.lecturer.user
        about_leaving = Notification.objects.create(recipient=lecturer, title="Withdrawn", message="Nur Aisyah Ahmad (RR3003) withdrew.")
        about_staying = Notification.objects.create(recipient=lecturer, title="New file", message="Nur Aisyah Ahmad (RR4004) uploaded a file.")

        self.assertEqual(self.remove("RR3003").data, {"removed": 1, "failed": []})

        about_leaving.refresh_from_db()
        about_staying.refresh_from_db()
        self.assertEqual(about_leaving.message, f"{REMOVED_NAME} (REMOVED-{leaving.pk}) withdrew.")
        self.assertEqual(about_staying.message, "Nur Aisyah Ahmad (RR4004) uploaded a file.")
        self.assertEqual(User.objects.get(pk=staying.user_id).full_name, "Nur Aisyah Ahmad")

    def test_only_the_office_removes_and_only_who_is_due(self):
        self.student("RR5005", "Due Person Here")
        self.student("RR6006", "Recent Person Here", years_ago=2)

        self.assertEqual(self.client.post("/api/registry/retention/remove/", {"students": ["RR5005"]}, format="json").status_code, 400)
        self.assertEqual(self.remove("RR6006").status_code, 409)
        self.client.force_authenticate(self.lecturer.user)
        self.assertEqual(self.remove("RR5005").status_code, 403)
        self.client.force_authenticate(self.office)

        self.assertEqual(self.remove("RR5005", "RR6006").data, {"removed": 1, "failed": []})
        self.assertEqual(Student.objects.get(matric_no="RR6006").user.full_name, "Recent Person Here")
        self.assertEqual(self.remove("RR5005").status_code, 409)

    def test_a_failure_leaves_that_student_as_they_were(self):
        broken = self.student("RR7007", "Broken Case Person")
        self.student("RR8008", "Fine Case Person")
        Notification.objects.create(recipient=broken.user, title="Kept")
        real = retention._clear_section_a

        def clear(student):
            if student.pk == broken.pk:
                raise RuntimeError("disk full")
            return real(student)

        with mock.patch("accounts.retention._clear_section_a", side_effect=clear), self.assertLogs("accounts.retention", "ERROR"):
            response = self.remove("RR7007", "RR8008")

        self.assertEqual(response.data, {"removed": 1, "failed": ["Broken Case Person"]})
        broken.refresh_from_db()
        self.assertEqual((broken.matric_no, broken.user.full_name, broken.data_removed_on), ("RR7007", "Broken Case Person", None))
        self.assertTrue(Notification.objects.filter(recipient=broken.user).exists())
        self.assertEqual(self.client.get("/api/registry/retention/").data["due"][0]["matric"], "RR7007")

    def test_a_student_no_longer_due_is_left_alone(self):
        back = self.student("RET900", "Aina Kembali", status=Student.Status.ACTIVE)
        recent = self.student("RET901", "Chong Baru", years_ago=2)
        with mock.patch.object(retention, "due_for_removal", return_value=([(back, None, None), (recent, None, None)], 0)):
            response = self.client.post(
                "/api/registry/retention/remove/", {"reference": "ANM/1", "students": ["RET900", "RET901"]}, format="json",
            )
        self.assertEqual(response.data, {"removed": 0, "failed": []})
        self.assertFalse(Student.objects.filter(data_removed_on__isnull=False).exists())
        self.assertFalse(RetentionRemoval.objects.exists())
