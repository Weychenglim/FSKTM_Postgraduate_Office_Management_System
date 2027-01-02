import os
from pathlib import Path
from unittest import mock

from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from announcements.models import Notification

from .fixtures import TEST_MEDIA, DocumentPeople, image_bytes, office_bytes, pdf_bytes
from .models import Document, DocumentEvent, DocumentType, DocumentVersion
from .test_access import DocumentClient


def stored_files():
    root = Path(settings.MEDIA_ROOT) / "documents"
    return {str(path) for path in root.rglob("*") if path.is_file()} if root.exists() else set()


@TEST_MEDIA
class UploadRuleTests(DocumentPeople, DocumentClient, APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.make_people()
        cls.make_checker()

    def setUp(self):
        cache.clear()

    def test_a_student_uploads_only_for_themselves(self):
        made = self.made(self.ali.user, "final-research-report", "", students=[self.bella.matric_no], name="Thesis_draft_1.pdf")
        self.assertEqual([s["matric"] for s in made["students"]], [self.ali.matric_no])
        self.assertEqual(made["title"], "Thesis draft 1")
        self.assertRegex(made["reference"], r"^DOC-\d{4}-\d{6}$")
        self.assertEqual(made["semester"]["id"], self.semester.pk)
        self.assertEqual(made["share"], {"supervisors": True, "panel": True, "coordinator": True})

    def test_student_refusals(self):
        response = self.send(self.deferred.user, "final-research-report")
        self.assertEqual((response.status_code, response.data["code"]), (403, "documents_need_active_status"))
        self.assertIn("type", self.send(self.ali.user, "staff-document").data)
        self.assertIn("file", self.send(self.ali.user, "supporting-document", name="marks.xlsx", content=office_bytes("xlsx")).data)
        self.assertIn("type", self.send(self.ali.user, "no-such-type").data)
        DocumentType.objects.filter(code="supporting-document").update(is_active=False)
        self.assertEqual(self.send(self.ali.user, "supporting-document").status_code, 400)

    def test_one_per_student_types_ask_for_a_new_version(self):
        first = self.made(self.ali.user, "final-research-report", "Draft 1")
        response = self.send(self.ali.user, "final-research-report", content=pdf_bytes(2))
        self.assertEqual(response.status_code, 409)
        self.assertEqual((response.data["code"], response.data["existingDocumentId"]), ("already_have_one", first["id"]))

    def test_staff_tag_only_their_own_students_through_allowed_relationships(self):
        response = self.send(self.supervisor, "supporting-document", students=[self.chen.matric_no])
        self.assertIn("You cannot add these students: DOC-S3", response.data["students"][0])
        response = self.send(self.panel, "p1-research-report", students=[self.ali.matric_no])
        self.assertIn("You cannot upload a P1 Research Report for: DOC-S1", response.data["students"][0])
        self.made(self.panel, "supporting-document", "Panel evaluation", students=[self.ali.matric_no])
        self.made(self.office, "supporting-document", "Office copy", students=[self.chen.matric_no])
        too_many = [f"X{n}" for n in range(51)]
        self.assertIn("at most 50", self.send(self.office, "supporting-document", students=too_many).data["students"][0])

    def test_staff_files_and_student_files_keep_to_their_types(self):
        self.assertIn("students", self.send(self.supervisor, "supporting-document").data)
        self.assertIn("staff files", self.send(self.supervisor, "staff-document", students=[self.ali.matric_no]).data["students"][0])
        made = self.made(self.supervisor, "staff-document", "Rubric", name="rubric.xlsx", content=office_bytes("xlsx"))
        self.assertEqual((made["isStaffFile"], made["staffAudience"]), (True, "ACADEMIC"))
        self.assertIn("programmes", self.send(self.office, "staff-document", programmes=["Master of Nothing"]).data)
        self.assertIn("audience", self.send(self.office, "staff-document", audience="EVERYONE").data)
        self.assertEqual(self.send(self.ali.user, "staff-document").status_code, 400)

    def test_staff_choose_the_semester_but_not_who_sees_it(self):
        made = self.made(
            self.supervisor, "supporting-document", "Ticks", students=[self.ali.matric_no],
            sharePanel="false", semester="none",
        )
        self.assertEqual(made["share"], {"supervisors": True, "panel": False, "coordinator": True})
        self.assertIsNone(made["semester"])
        self.assertIn("semester", self.send(self.supervisor, "supporting-document", students=[self.ali.matric_no], semester="99999").data)

    def test_duplicates_need_a_confirmation(self):
        content = pdf_bytes(3)
        self.made(self.ali.user, "supporting-document", "Letter one", content=content)
        response = self.send(self.ali.user, "supporting-document", content=content)
        self.assertEqual(response.status_code, 409)
        self.assertTrue(response.data["requiresAcknowledgement"])
        self.made(self.ali.user, "supporting-document", "Letter again", content=content, acknowledgeWarnings="true")

    @override_settings(DOCUMENT_UPLOAD_THROTTLE_RATE="2/hour")
    def test_uploads_are_throttled(self):
        self.made(self.ali.user, "supporting-document", "One")
        self.made(self.ali.user, "supporting-document", "Two", content=pdf_bytes(2))
        self.assertEqual(self.send(self.ali.user, "supporting-document", content=pdf_bytes(3)).status_code, 429)
        self.client.force_authenticate(self.ali.user)
        self.assertEqual(self.client.get("/api/documents/").status_code, 200)

    def test_a_failed_save_leaves_no_stored_file(self):
        before = stored_files()
        with mock.patch.object(DocumentVersion, "save", side_effect=RuntimeError("database down")):
            with self.assertRaises(RuntimeError):
                self.send(self.ali.user, "supporting-document")
        self.assertEqual(stored_files(), before)
        self.assertFalse(Document.objects.exists())

    def test_notice_failure_rolls_back_upload_and_preserves_previous_version(self):
        before = stored_files()
        with mock.patch("documents.services.send_upload_notices", side_effect=RuntimeError("notice failed")):
            with self.assertRaisesRegex(RuntimeError, "notice failed"):
                self.send(self.ali.user, "supporting-document")
        self.assertFalse(Document.objects.exists())
        self.assertEqual(stored_files(), before)

        first = self.made(self.ali.user, "supporting-document", "Evidence")
        before = stored_files()
        from .fixtures import upload
        with mock.patch("documents.services.send_upload_notices", side_effect=RuntimeError("notice failed")):
            with self.assertRaisesRegex(RuntimeError, "notice failed"):
                self.client.post(f"/api/documents/{first['id']}/versions/",
                                 {"file": upload("revision.pdf", pdf_bytes(2))}, format="multipart")
        document = Document.objects.get(pk=first["id"])
        self.assertEqual(document.current_version.number, 1)
        self.assertEqual(document.versions.count(), 1)
        self.assertEqual(stored_files(), before)


@TEST_MEDIA
class NoticeTests(DocumentPeople, DocumentClient, APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.make_people()

    def setUp(self):
        cache.clear()

    def notified(self, document):
        return set(Notification.objects.filter(record_id=str(document["id"])).values_list("recipient__full_name", flat=True))

    def test_supervisors_hear_when_their_student_uploads(self):
        with self.captureOnCommitCallbacks(execute=True):
            thesis = self.made(self.ali.user, "final-research-report", "Thesis")
        self.assertEqual(self.notified(thesis), {"Dr Supervisor", "Dr Co"})
        row = Notification.objects.filter(record_id=str(thesis["id"])).first()
        self.assertEqual((row.target_module, row.record_type, row.event_key), ("FILES", "STUDENT_DOCUMENT", f"documents:uploaded:{thesis['id']}"))
        with self.captureOnCommitCallbacks(execute=True):
            letter = self.made(self.ali.user, "supporting-document", "Medical letter", content=pdf_bytes(2))
        self.assertEqual(self.notified(letter), {"Dr Supervisor", "Dr Co"})

    def test_staff_uploads_reach_the_people_the_type_names(self):
        with self.captureOnCommitCallbacks(execute=True):
            report = self.made(self.supervisor, "turnitin-report", "Turnitin", students=[self.ali.matric_no, self.bella.matric_no])
        self.assertEqual(self.notified(report), {"Dr Co", "Dr Panel", "Prof Coordinator"})
        with self.captureOnCommitCallbacks(execute=True):
            approval = self.made(self.supervisor, "supporting-document", "Ethics approval", students=[self.ali.matric_no, self.bella.matric_no], content=pdf_bytes(3))
        self.assertEqual(self.notified(approval), {"Dr Co", "Prof Coordinator"})
        with self.captureOnCommitCallbacks(execute=True):
            rubric = self.made(self.coordinator, "staff-document", "Rubric")
        self.assertEqual(self.notified(rubric), {"Dr Supervisor", "Dr Co", "Dr Panel", "Dr Outsider"})
        with self.captureOnCommitCallbacks(execute=True):
            private = self.made(self.supervisor, "staff-document", "To office", audience="OFFICE", content=pdf_bytes(2))
        self.assertEqual(self.notified(private), set())

    def test_everyone_told_about_a_file_is_emailed_unless_alerts_are_off(self):
        type(self.co_supervisor).objects.filter(pk=self.co_supervisor.pk).update(email_notifications=False)
        with self.captureOnCommitCallbacks(execute=True):
            thesis = self.made(self.ali.user, "final-research-report", "Thesis")
        self.assertEqual(self.notified(thesis), {"Dr Supervisor", "Dr Co"})
        self.assertEqual([(message.to, message.subject) for message in mail.outbox], [([self.supervisor.email], "New file from Ali Hassan")])
        self.assertIn(f"/files/documents/{thesis['id']}", mail.outbox[0].body)


@TEST_MEDIA
class ListingTests(DocumentPeople, DocumentClient, APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.make_people()
        cls.make_checker()

    def setUp(self):
        cache.clear()
        self.made(self.ali.user, "final-research-report", "Ali thesis")
        self.made(self.ali.user, "ai-use-declaration", "Ali form", name="form.png",
                  content=image_bytes())
        self.made(self.supervisor, "supporting-document", "Evaluation", students=[self.bella.matric_no], semester="none")
        self.made(self.office, "staff-document", "Rubric", name="rubric.docx", content=office_bytes("docx"))

    def test_filters_and_search(self):
        office = self.office
        self.assertIn("Ali form", self.titles(self.checker))
        self.assertEqual(self.titles(office, "?view=staff"), {"Rubric"})
        self.assertEqual(self.titles(office, "?view=mine"), {"Rubric"})
        self.assertEqual(self.titles(office, "?type=final-research-report"), {"Ali thesis"})
        self.assertEqual(self.titles(office, "?group=STAFF"), {"Rubric"})
        self.assertEqual(self.titles(office, f"?student={self.ali.matric_no.lower()}"), {"Ali thesis", "Ali form"})
        self.assertEqual(self.titles(office, "?uploader=students"), {"Ali thesis", "Ali form"})
        self.assertEqual(self.titles(office, "?uploader=staff"), {"Evaluation", "Rubric"})
        self.assertEqual(self.titles(office, "?kind=IMAGE"), {"Ali form"})
        self.assertEqual(self.titles(office, "?kind=DOCX"), {"Rubric"})
        self.assertEqual(self.titles(office, "?semester=none"), {"Evaluation"})
        self.assertEqual(self.titles(office, f"?semester={self.semester.pk}&type=final-research-report"), {"Ali thesis"})
        self.assertEqual(self.titles(office, "?q=ali hassan"), {"Ali thesis", "Ali form"})
        self.assertEqual(self.titles(office, f"?q={self.bella.matric_no}"), {"Evaluation"})
        self.assertEqual(self.titles(office, "?q=nothing matches"), set())
        reference = Document.objects.get(title="Rubric").reference
        self.assertEqual(self.titles(office, f"?q={reference}"), {"Rubric"})
        self.assertEqual(self.titles(office, "?from=2000-01-01&to=2999-12-31"), {"Ali thesis", "Ali form", "Evaluation", "Rubric"})
        self.assertEqual(self.titles(office, "?to=2000-01-01"), set())

    def test_paging_ordering_and_bad_values(self):
        self.client.force_authenticate(self.office)
        page = self.client.get("/api/documents/?limit=2&offset=1&ordering=title").data
        self.assertEqual((page["count"], page["limit"], page["offset"]), (4, 2, 1))
        self.assertEqual([row["title"] for row in page["results"]], ["Ali thesis", "Evaluation"])
        for query in ("limit=0", "limit=101", "offset=-1", "ordering=size", "view=everything", "from=yesterday", "view=check"):
            self.assertEqual(self.client.get(f"/api/documents/?{query}").status_code, 400, query)

    def test_the_list_uses_a_fixed_number_of_queries(self):
        self.client.force_authenticate(self.office)
        with CaptureQueriesContext(connection) as few:
            self.client.get("/api/documents/")
        for number in range(6):
            self.made(self.office, "supporting-document", f"More {number}", students=[self.ali.matric_no, self.bella.matric_no],
                      content=pdf_bytes(number + 2))
        self.client.force_authenticate(self.office)
        with CaptureQueriesContext(connection) as many:
            self.client.get("/api/documents/")
        self.assertEqual(len(few.captured_queries), len(many.captured_queries))

    def test_summary_options_and_student_search(self):
        self.client.force_authenticate(self.office)
        self.assertEqual(
            self.client.get("/api/documents/summary/").data,
            {"all": 4, "staffFiles": 1, "mine": 1, "archived": 0},
        )
        self.assertFalse(self.client.get("/api/documents/options/").data["canSeeSubmissions"])
        self.assertFalse(self.client.get("/api/documents/options/").data["isCoordinator"])
        self.client.force_authenticate(self.supervisor)
        self.assertFalse(self.client.get("/api/documents/options/").data["isCoordinator"])
        self.client.force_authenticate(self.checker)
        self.assertTrue(self.client.get("/api/documents/options/").data["canSeeSubmissions"])
        self.assertTrue(self.client.get("/api/documents/options/").data["isCoordinator"])
        self.client.force_authenticate(self.ali.user)
        options = self.client.get("/api/documents/options/").data
        codes = {t["code"] for t in options["types"]}
        self.assertIn("final-research-report", codes)
        self.assertNotIn("staff-document", codes)
        self.assertNotIn("semesters", options)
        self.assertEqual(self.client.get("/api/documents/students/").status_code, 403)
        self.client.force_authenticate(self.supervisor)
        found = {row["matric"]: row for row in self.client.get("/api/documents/students/").data}
        self.assertEqual(set(found), {self.ali.matric_no, self.bella.matric_no})
        self.assertEqual(found[self.ali.matric_no]["relation"], "Your supervisee")
        self.assertEqual(found[self.ali.matric_no]["supervisors"], ["Dr Co"])
        self.assertEqual(found[self.ali.matric_no]["panel"], ["Dr Panel"])
        self.assertEqual(found[self.bella.matric_no]["coordinators"], ["Prof Coordinator"])
        self.assertEqual([row["matric"] for row in self.client.get("/api/documents/students/?search=bella").data], [self.bella.matric_no])
        self.assertEqual(found[self.ali.matric_no]["roles"], ["SUPERVISOR"])

    def test_student_header(self):
        self.client.force_authenticate(self.office)
        header = self.client.get(f"/api/documents/students/{self.ali.matric_no.lower()}/").data
        self.assertEqual(
            (header["name"], header["supervisors"], header["panel"], header["letters"]),
            ("Ali Hassan", ["Dr Supervisor", "Dr Co"], ["Dr Panel"], 0),
        )
        self.client.force_authenticate(self.panel)
        self.assertIsNone(self.client.get(f"/api/documents/students/{self.ali.matric_no}/").data["letters"])
        for user in (self.outsider, self.ali.user):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(f"/api/documents/students/{self.ali.matric_no}/").status_code, 404)


@TEST_MEDIA
class DownloadAndDeleteTests(DocumentPeople, DocumentClient, APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.make_people()

    def setUp(self):
        cache.clear()
        self.content = pdf_bytes(2)
        self.thesis = self.made(self.ali.user, "final-research-report", "Thesis", name="My Thesis.pdf", content=self.content)

    def test_download_sends_the_file_privately(self):
        self.client.force_authenticate(self.supervisor)
        response = self.client.get(f"/api/documents/{self.thesis['id']}/download/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(b"".join(response.streaming_content), self.content)
        self.assertIn('attachment; filename="My Thesis.pdf"', response["Content-Disposition"])
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertTrue(DocumentEvent.objects.filter(action="DOWNLOADED", actor=self.supervisor).exists())

    def test_a_missing_stored_file_is_reported(self):
        version = Document.objects.get(pk=self.thesis["id"]).current_version
        os.remove(version.file.path)
        self.client.force_authenticate(self.office)
        response = self.client.get(f"/api/documents/{self.thesis['id']}/download/")
        self.assertEqual((response.status_code, response.data["code"]), (404, "file_missing"))

    def test_only_the_uploader_deletes_and_the_history_keeps_a_line(self):
        path = Document.objects.get(pk=self.thesis["id"]).current_version.file.path
        self.client.force_authenticate(self.office)
        self.assertEqual(self.client.delete(f"/api/documents/{self.thesis['id']}/").status_code, 403)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.delete(f"/api/documents/{self.thesis['id']}/").status_code, 404)
        self.client.force_authenticate(self.ali.user)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(f"/api/documents/{self.thesis['id']}/").status_code, 204)
        self.assertFalse(Document.objects.filter(pk=self.thesis["id"]).exists())
        self.assertFalse(os.path.exists(path))
        line = DocumentEvent.objects.get(action="DELETED")
        self.assertIsNone(line.document_id)
        self.assertEqual((line.title, line.details["uploadedBy"]), ("Thesis", "Ali Hassan"))
        self.assertEqual(line.details["students"], [{"name": "Ali Hassan", "matric": self.ali.matric_no}])
