"""What a submission remembers: the exact version it was sent, and each student's own due date."""
import hashlib
from datetime import timedelta
from importlib import import_module

from django.apps import apps
from django.core import mail
from django.utils import timezone

from accounts.models import CoordinatorDelegation, Student
from announcements.models import Notification

from .fixtures import CS, DS, TEST_MEDIA, pdf_bytes, upload
from .models import Document, DocumentVersion, SubmissionChange, SubmissionEntry
from .submissions import due_text
from .test_submissions import BASE, SubmissionBase, at

TYPE = "p1-research-report"


@TEST_MEDIA
class SentVersionTests(SubmissionBase):
    def open(self, pk, is_open):
        self.client.force_authenticate(self.coordinator)
        self.assertEqual(self.client.post(f"{BASE}{pk}/open/", {"open": is_open}, format="json").status_code, 200)

    def downloaded(self, user, document_id, version):
        self.client.force_authenticate(user)
        response = self.client.get(f"/api/documents/{document_id}/download/?version={version}")
        self.assertEqual(response.status_code, 200)
        return b"".join(response.streaming_content)

    def send(self, pk, content, when):
        with at(when):
            response = self.hand_in(self.bella, pk, content=content)
        self.assertEqual(response.status_code, 201, response.data)

    def two_sent(self):
        """Version 1 to the draft, which then closes, and version 2 to the final."""
        draft = self.made(title="Draft", type=TYPE)
        self.send(draft, self.one, self.due - timedelta(days=3))
        self.open(draft, False)
        final = self.made(title="Final", type=TYPE)
        self.send(final, self.two, self.due - timedelta(days=1))
        return draft, final

    def setUp(self):
        super().setUp()
        self.one, self.two = pdf_bytes(1), pdf_bytes(2)

    def test_a_closed_submission_keeps_the_version_it_was_sent(self):
        draft, final = self.two_sent()
        first, second = self.row(draft, "DOC-S2"), self.row(final, "DOC-S2")
        self.assertEqual(first["documentId"], second["documentId"])
        self.assertEqual((first["version"], second["version"]), (1, 2))
        self.assertEqual(first["sentAt"], timezone.localtime(self.due - timedelta(days=3)).isoformat())
        for user in (self.coordinator, self.office):
            self.assertEqual(self.downloaded(user, first["documentId"], first["version"]), self.one)
            self.assertEqual(self.downloaded(user, second["documentId"], second["version"]), self.two)
        self.assertEqual(SubmissionEntry.objects.get(submission_id=draft).version.sha256, hashlib.sha256(self.one).hexdigest())

    def test_staff_and_the_student_are_told_which_version_was_sent(self):
        draft, final = self.two_sent()
        document = SubmissionEntry.objects.get(submission_id=draft).document_id
        self.client.force_authenticate(self.office)
        links = self.client.get(f"/api/documents/{document}/").data["submissions"]
        self.assertEqual({link["title"]: link["version"] for link in links}, {"Draft": 1, "Final": 2})
        self.assertEqual([self.card(self.bella, pk)["version"] for pk in (draft, final)], [1, 2])
        self.assertEqual(self.card(self.bella, draft)["fileName"], "report.pdf")

    def test_an_open_submission_keeps_its_version_until_the_student_sends_to_it_again(self):
        draft = self.made(title="Draft", type=TYPE)
        final = self.made(title="Final", type=TYPE)
        self.send(draft, self.one, self.due - timedelta(days=3))
        self.send(final, self.two, self.due - timedelta(days=2))
        self.assertEqual(self.row(draft, "DOC-S2")["version"], 1)
        with at(self.due - timedelta(days=1)):
            self.assertEqual(self.hand_in(self.bella, draft, content=self.one).status_code, 409)
        self.send(draft, self.two, self.due - timedelta(days=1))
        self.assertEqual(self.row(draft, "DOC-S2")["version"], 2)
        self.assertEqual(Document.objects.get(doc_type__code=TYPE).versions.count(), 2)

    def test_a_version_added_on_the_file_page_counts_only_while_it_is_open(self):
        draft = self.made(title="Draft", type=TYPE)
        self.send(draft, self.one, self.due - timedelta(days=3))
        document = SubmissionEntry.objects.get().document_id
        self.client.force_authenticate(self.bella.user)
        url = f"/api/documents/{document}/versions/"
        with at(self.due - timedelta(days=2)):
            self.assertEqual(self.client.post(url, {"file": upload("v2.pdf", self.two)}, format="multipart").status_code, 201)
        self.assertEqual(self.row(draft, "DOC-S2")["version"], 2)
        self.open(draft, False)
        self.client.force_authenticate(self.bella.user)
        self.assertEqual(self.client.post(url, {"file": upload("v3.pdf", pdf_bytes(3))}, format="multipart").status_code, 409)
        self.assertEqual(self.row(draft, "DOC-S2")["version"], 2)

    def test_older_rows_get_their_version_only_when_it_is_certain(self):
        draft, final = self.two_sent()
        fill = import_module("documents.migrations.0013_fill_submission_entry_versions").fill_versions
        entries = SubmissionEntry.objects.order_by("submission_id")

        def refill(*stored):
            for number, when in enumerate(stored, start=1):
                DocumentVersion.objects.filter(number=number).update(uploaded_at=when)
            entries.update(version=None)
            fill(apps, None)
            return [entry.version.number if entry.version else None for entry in entries.all()]

        first, second = (entry.last_sent_at for entry in entries)
        soon = timedelta(seconds=1)
        self.assertEqual(refill(first + soon, second + soon), [1, 2])
        self.assertEqual(refill(first + soon, first + 2 * soon), [None, None])
        self.client.force_authenticate(self.coordinator)
        self.assertIsNone(self.row(draft, "DOC-S2")["version"])


@TEST_MEDIA
class ExtensionAndClassDateTests(SubmissionBase):
    def extend(self, pk, days):
        self.client.force_authenticate(self.coordinator)
        response = self.client.post(
            f"{BASE}{pk}/extensions/", {"matric": "DOC-S2", "dueAt": self.day(days), "reason": "MEDICAL"}, format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

    def day(self, days):
        return timezone.localtime(self.due + timedelta(days=days)).isoformat()

    def test_a_later_class_date_counts_over_an_earlier_extension(self):
        pk = self.made()
        self.extend(pk, 2)
        self.assertEqual(self.card(self.bella, pk)["extended"], True)
        self.assertEqual(self.edit(pk, dueAt=self.day(5)).status_code, 200)
        with at(self.due + timedelta(days=3)):
            card = self.card(self.bella, pk)
            self.assertEqual((card["dueAt"], card["canSend"], card["lateIfSentNow"], card["extended"]), (self.day(5), True, False, False))
            self.assertEqual(self.hand_in(self.bella, pk).status_code, 201)
        row = self.row(pk, "DOC-S2")
        self.assertEqual((row["state"], row["lateBySeconds"], row["dueAt"], row["extension"]["inUse"]), ("ON_TIME", None, self.day(5), False))
        self.assertEqual(self.detail(pk)["counts"]["extensions"], 0)

    def test_the_extension_counts_again_when_the_class_date_moves_back(self):
        pk = self.made()
        self.extend(pk, 2)
        self.edit(pk, dueAt=self.day(5))
        with at(self.due + timedelta(days=1)):
            self.assertEqual(self.hand_in(self.bella, pk).status_code, 201)
        back = self.edit(pk, dueAt=self.day(0))
        self.assertEqual(back.status_code, 200, back.data)
        row = self.row(pk, "DOC-S2")
        self.assertEqual((row["state"], row["dueAt"], row["extension"]["inUse"]), ("ON_TIME", self.day(2), True))

    def test_the_late_warning_uses_the_date_that_counts(self):
        pk = self.made()
        self.extend(pk, 2)
        self.edit(pk, dueAt=self.day(5))
        with at(self.due + timedelta(days=3)):
            self.assertEqual(self.hand_in(self.bella, pk).status_code, 201)
        asked = self.edit(pk, dueAt=self.day(1))
        self.assertEqual((asked.status_code, asked.data["count"]), (409, 1))

    def test_removing_an_extension_the_class_date_passed_changes_nothing(self):
        pk = self.made()
        self.extend(pk, 2)
        self.edit(pk, dueAt=self.day(5))
        with at(self.due + timedelta(days=3)):
            self.hand_in(self.bella, pk)
        self.client.force_authenticate(self.coordinator)
        self.assertEqual(self.client.delete(f"{BASE}{pk}/extensions/DOC-S2/").status_code, 200)
        self.assertEqual(self.row(pk, "DOC-S2")["state"], "ON_TIME")


@TEST_MEDIA
class ReminderDateTests(SubmissionBase):
    def setUp(self):
        super().setUp()
        self.later = self.due + timedelta(days=2)

    def remind(self, pk):
        Notification.objects.all().delete()
        mail.outbox.clear()
        self.client.force_authenticate(self.checker)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"{BASE}{pk}/remind/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["sent"], 2)
        notices = {note.recipient_id: f"{note.summary} {note.message}" for note in Notification.objects.filter(record_type="SUBMISSION")}
        emails = {message.to[0]: message.body for message in mail.outbox}
        return notices, emails

    def ready(self):
        with self.captureOnCommitCallbacks(execute=True):
            pk = self.make(user=self.checker, programmes=[DS]).data["id"]
        given = self.client.post(
            f"{BASE}{pk}/extensions/", {"matric": "DOC-S3", "dueAt": self.later.isoformat(), "reason": "MEDICAL"}, format="json",
        )
        self.assertEqual(given.status_code, 200, given.data)
        return pk

    def test_each_student_is_reminded_with_their_own_due_date(self):
        notices, emails = self.remind(self.ready())
        for student, mine, other in ((self.ali, self.due, self.later), (self.chen, self.later, self.due)):
            for text in (notices[student.user_id], emails[student.user.email]):
                self.assertIn(due_text(mine), text)
                self.assertNotIn(due_text(other), text)

    def test_a_class_date_past_the_extension_is_the_one_they_are_given(self):
        pk = self.ready()
        moved = self.due + timedelta(days=5)
        data = self.detail(pk, self.checker)
        changed = self.client.patch(f"{BASE}{pk}/", {
            "title": data["title"], "type": data["type"]["code"], "programmes": data["programmes"], "stage": data["stage"],
            "dueAt": moved.isoformat(), "afterDue": data["afterDue"],
        }, format="json")
        self.assertEqual(changed.status_code, 200, changed.data)
        notices, emails = self.remind(pk)
        for student in (self.ali, self.chen):
            self.assertIn(due_text(moved), notices[student.user_id])
            self.assertIn(due_text(moved), emails[student.user.email])


@TEST_MEDIA
class NoLongerExpectedTests(SubmissionBase):
    def setUp(self):
        super().setUp()
        self.pk = self.made(type=TYPE)
        self.assertEqual(self.hand_in(self.bella, self.pk).status_code, 201)
        self.entry = SubmissionEntry.objects.get()

    def status(self, value):
        Student.objects.filter(pk=self.bella.pk).update(status=value)
        self.bella.refresh_from_db()

    def add_version(self):
        self.client.force_authenticate(self.bella.user)
        return self.client.post(
            f"/api/documents/{self.entry.document_id}/versions/", {"file": upload("v2.pdf", pdf_bytes(2))}, format="multipart",
        )

    def test_the_sent_file_can_be_read_but_not_replaced(self):
        Student.objects.filter(pk=self.bella.pk).update(programme=DS)
        self.assertEqual(self.hand_in(self.bella, self.pk, pages=2).status_code, 409)
        refused = self.add_version()
        self.assertEqual((refused.status_code, refused.data["code"]), (409, "submission_refused"))
        self.assertEqual(DocumentVersion.objects.filter(document=self.entry.document_id).count(), 1)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.version.number, 1)

        card = self.card(self.bella, self.pk)
        self.assertEqual((card["canSend"], card["state"], card["version"]), (False, "ON_TIME", 1))
        self.client.force_authenticate(self.bella.user)
        self.assertEqual(self.client.get(f"/api/documents/{self.entry.document_id}/download/").status_code, 200)

    def test_coming_back_opens_it_again(self):
        self.status(Student.Status.DEFERRED)
        self.assertFalse(self.card(self.bella, self.pk)["canSend"])
        self.assertFalse(self.row(self.pk, "DOC-S2")["expected"])
        self.status(Student.Status.ACTIVE)
        self.assertTrue(self.card(self.bella, self.pk)["canSend"])
        self.assertEqual(self.hand_in(self.bella, self.pk, pages=2).status_code, 201)
        self.assertEqual(self.row(self.pk, "DOC-S2")["version"], 2)


@TEST_MEDIA
class ChangedDateNoticeTests(SubmissionBase):
    def setUp(self):
        super().setUp()
        self.pk = self.made(title="Draft", type=TYPE)
        self.clear()

    def clear(self):
        Notification.objects.all().delete()
        mail.outbox.clear()

    def told(self, student=None):
        user = (student or self.bella).user
        notices = list(Notification.objects.filter(recipient=user, record_type="SUBMISSION").values_list("title", "message"))
        self.assertEqual(len([message for message in mail.outbox if message.to == [user.email]]), len(notices))
        self.clear()
        return notices

    def change(self, **body):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.edit(self.pk, **body)
        self.assertEqual(response.status_code, 200, response.data)

    def post(self, path, body=None, method="post"):
        self.client.force_authenticate(self.coordinator)
        with self.captureOnCommitCallbacks(execute=True):
            response = getattr(self.client, method)(f"{BASE}{self.pk}/{path}", body or {}, format="json")
        self.assertEqual(response.status_code, 200, response.data)

    def extend(self, due):
        self.post("extensions/", {"matric": "DOC-S2", "dueAt": due.isoformat(), "reason": "MEDICAL"})

    def test_a_new_due_date_is_told(self):
        later = self.due + timedelta(days=2)
        self.change(dueAt=later.isoformat())
        self.assertEqual(self.told(), [("Due date changed: Draft", f"Draft is now due {due_text(later)}.")])
        self.change(title="Draft", instructions="Use the faculty template.")
        self.assertEqual(self.told(), [])

    def test_a_student_who_sent_it_is_not_told_a_new_date(self):
        self.hand_in(self.bella, self.pk)
        self.clear()
        self.change(dueAt=(self.due + timedelta(days=2)).isoformat())
        self.assertEqual(self.told(), [])

    def test_an_extension_given_and_removed_is_told(self):
        later = self.due + timedelta(days=3)
        self.extend(later)
        self.assertEqual(self.told(), [("Extension given: Draft", f"You have more time for Draft. It is now due {due_text(later)}.")])
        self.change(dueAt=(self.due + timedelta(days=1)).isoformat())
        self.assertEqual(self.told(), [])
        self.post("extensions/DOC-S2/", method="delete")
        self.assertEqual(
            self.told(),
            [("Extension removed: Draft", f"Your extension for Draft was removed. It is due {due_text(self.due + timedelta(days=1))}.")],
        )

    def test_an_extension_that_gives_no_more_time_yet_says_so(self):
        self.post("open/", {"open": False})
        self.clear()
        later = self.due + timedelta(days=3)
        self.extend(later)
        self.assertEqual(
            self.told(),
            [("Extension given: Draft", f"You have more time for Draft. It is now due {due_text(later)}. It is closed for now.")],
        )
        self.post("open/", {"open": True})
        self.clear()
        with at(self.due + timedelta(days=9)):
            self.extend(self.due + timedelta(days=4))
        self.assertEqual(
            self.told(),
            [("Extension given: Draft", f"Your due date for Draft is now {due_text(self.due + timedelta(days=4))}.")],
        )

    def test_closing_and_reopening_is_told(self):
        self.post("open/", {"open": False})
        self.assertEqual(self.told(), [("Submission closed: Draft", "Draft is closed. You can no longer send this file.")])
        self.post("open/", {"open": True})
        self.assertEqual(self.told(), [("Submission open again: Draft", f"Draft is open again. It is due {due_text(self.due)}.")])

    def test_a_changed_late_rule_tells_only_students_whose_access_changed(self):
        until = self.due + timedelta(days=6)
        reopened = ("Submission open again: Draft", f"You can send Draft again until {due_text(until)}. It was due {due_text(self.due)}, so it will be marked late.")
        closed = ("Submission closed: Draft", "Draft is closed. You can no longer send this file.")
        late = {"afterDue": "ACCEPT_LATE", "lateUntil": until.isoformat()}
        steps = (
            (late, reopened),
            (late, None),
            ({"afterDue": "CLOSE", "lateUntil": None}, closed),
            (late, reopened),
            ({"afterDue": "ACCEPT_LATE", "lateUntil": (self.due + timedelta(days=1)).isoformat()}, closed),
        )
        with at(self.due + timedelta(days=2)):
            for body, notice in steps:
                with self.subTest(body=body):
                    self.change(**body)
                    self.assertEqual(self.told(), [notice] if notice else [])
                    self.assertEqual(self.card(self.bella, self.pk)["canSend"], notice == reopened or (notice is None and body is late))
            self.extend(self.due + timedelta(days=4))
            self.clear()
            self.change(**late)
            self.assertEqual(self.told(), [])
        with at(self.due - timedelta(days=1)):
            self.change(afterDue="CLOSE", lateUntil=None)
            self.assertEqual(self.told(), [])

    def test_saving_without_changes_adds_nothing_to_the_history(self):
        self.change(title="Draft report")
        changes = SubmissionChange.objects.filter(submission_id=self.pk)
        before = changes.count()
        self.change()
        self.assertEqual(changes.count(), before)

    def test_students_added_or_dropped_by_a_change_are_told(self):
        today = timezone.localdate()
        CoordinatorDelegation.objects.create(
            coordinator=self.coordinator, programme=DS, starts_on=today, ends_on=today, justification="Cover leave", granted_by=self.office,
        )
        self.change(programmes=[CS, DS])
        self.assertEqual([title for title, _message in self.told(self.ali)], ["New submission: Draft"])
        self.change(programmes=[DS])
        self.assertEqual([title for title, _message in self.told()], ["Submission withdrawn: Draft"])
        self.change(programmes=[CS, DS])
        self.assertEqual([title for title, _message in self.told()], ["New submission: Draft"])


@TEST_MEDIA
class RestoreTests(SubmissionBase):
    def test_a_replaced_file_is_not_restored_beside_the_new_one(self):
        pk = self.made(type=TYPE)
        self.hand_in(self.bella, pk)
        first = SubmissionEntry.objects.get().document_id
        self.client.force_authenticate(self.coordinator)
        archived = self.client.post(f"/api/documents/{first}/archive/", {"reason": "Wrong file.", "confirmed": True}, format="json")
        self.assertEqual(archived.status_code, 200, archived.data)
        self.assertEqual(self.hand_in(self.bella, pk, pages=2).status_code, 201)
        self.client.force_authenticate(self.coordinator)
        refused = self.client.post(f"/api/documents/{first}/restore/", {}, format="json")
        self.assertEqual((refused.status_code, refused.data["code"]), (409, "already_replaced"))
        self.assertEqual(Document.objects.filter(uploaded_by=self.bella.user, archived_at__isnull=True).count(), 1)
