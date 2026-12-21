"""A student's status and the active semester never disagree, whatever order the office works in."""
from collections import deque
from unittest.mock import patch

from django.db import transaction
from django.test import override_settings
from rest_framework.test import APITestCase

from academics.models import AcademicSemester
from academics.services import SemesterConflict, activate_semester
from academics.test_capacity_helpers import publish_test_capacity_plan
from accounts.models import ParticipantLifecycleAudit, Student, StudentCompletion, StudentSemester, User
from accounts.semester_rules import LEAVE_OUTCOMES, move_everyone_on
from accounts.test_registry_semesters import make_student, semesters_for
from accounts.test_student_lifecycle import Base, make_semester
from announcements.models import Notification

Outcome = StudentSemester.Outcome
NOW, NEXT = ("2026/2027", "SEMESTER_I"), ("2026/2027", "SEMESTER_II")
DEFERRED, ACTIVE = Student.Status.DEFERRED, Student.Status.ACTIVE
FAST = override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])


class OfficeActions(APITestCase):
    def act(self, action, **body):
        url = f"/api/registry/students/{self.student.matric_no}/status-action/"
        return self.client.post(url, {"action": action, "reason": "Approved", **body}, format="json")

    def outcome(self, key=NOW):
        row = self.student.semesters.filter(session=key[0], term=key[1]).first()
        return row.outcome if row else None

    def status(self):
        self.student.refresh_from_db()
        return self.student.status

    def set_semester(self, key, outcome):
        base = f"/api/registry/students/{self.student.matric_no}/semesters/"
        row = self.student.semesters.filter(session=key[0], term=key[1]).first()
        if row:
            return self.client.patch(f"{base}{row.pk}/", {"outcome": outcome}, format="json")
        return self.client.post(base, {"session": key[0], "term": key[1], "outcome": outcome}, format="json")


@FAST
class ActivationTests(OfficeActions):
    @classmethod
    def setUpTestData(cls):
        cls.office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        cls.target = make_semester(cls.office, *NOW, active=False)
        publish_test_capacity_plan(cls.target, cls.office)

    def ready(self, matric, status, outcome, when="Semester I, 2026/2027"):
        student = make_student(matric, intake="2025/2026 Semester I", status=status)
        semesters_for(student, "Semester II, 2025/2026", outcome=Outcome.LEAVE if status == DEFERRED else Outcome.STUDIED)
        semesters_for(student, when, outcome=outcome)
        return student

    def activate(self):
        with self.captureOnCommitCallbacks(execute=True):
            activate_semester(self.target, actor=self.office, reason="New semester")

    def test_the_saved_semester_decides_the_status_and_is_kept(self):
        cases = {
            "AT1": (ACTIVE, Outcome.LEAVE_MEDICAL, DEFERRED),
            "AT2": (DEFERRED, Outcome.STUDIED, ACTIVE),
            "AT3": (DEFERRED, Outcome.NOT_REGISTERED, ACTIVE),
            "AT4": (DEFERRED, Outcome.LEAVE, DEFERRED),
            "AT5": (ACTIVE, Outcome.NOT_REGISTERED, ACTIVE),
        }
        for matric, (status, outcome, _after) in cases.items():
            self.ready(matric, status, outcome)
        self.activate()
        for matric, (before, outcome, after) in cases.items():
            with self.subTest(matric=matric):
                self.student = Student.objects.get(matric_no=matric)
                self.assertEqual((self.student.status, self.outcome()), (after, outcome))
                audits = ParticipantLifecycleAudit.objects.filter(student=self.student)
                self.assertEqual(audits.count(), int(before != after))
        told = Notification.objects.get(recipient=Student.objects.get(matric_no="AT1").user, record_type="STUDENT_STATUS")
        self.assertIn("Leave was recorded for Semester I, 2026/2027 Session. You cannot upload", told.message)
        before = ParticipantLifecycleAudit.objects.count()
        move_everyone_on(AcademicSemester.objects.get(pk=self.target.pk), self.office)
        self.assertEqual(ParticipantLifecycleAudit.objects.count(), before)

    def test_a_status_that_cannot_change_stops_the_activation(self):
        self.ready("AT6", ACTIVE, Outcome.LEAVE)
        self.ready("AT7", DEFERRED, Outcome.STUDIED)
        with patch("accounts.participant_lifecycle.mark_current_semester_as_leave", side_effect=ValueError("stopped")):
            with self.assertRaisesMessage(SemesterConflict, "Could not start the recorded leave for AT6"):
                self.activate()
        self.target.refresh_from_db()
        self.assertEqual(self.target.lifecycle_status, "DRAFT")
        self.assertEqual(Student.objects.get(matric_no="AT7").status, DEFERRED)
        self.assertFalse(ParticipantLifecycleAudit.objects.exists())


class LeaveAndReturnTests(Base, OfficeActions):
    def act(self, action, **body):
        return OfficeActions.act(self, action, **body)

    def setUp(self):
        super().setUp()
        self.key = (self.portal.academic_session, self.portal.term)
        self.student = make_student("LR1")
        semesters_for(self.student, "Semester I, 2026/2027", "Semester II, 2026/2027", "Special Semester, 2026/2027")

    def test_leave_never_replaces_not_registered(self):
        self.assertEqual(self.set_semester(self.key, "NOT_REGISTERED").status_code, 200)
        routes = {
            "status action": lambda: self.act("LEAVE", outcome="LEAVE"),
            "participants": lambda: self.client.post("/api/accounts/participants/students/LR1/transition/", {"targetStatus": "DEFERRED", "reason": "Approved"}, format="json"),
            "record": lambda: self.client.patch("/api/registry/students/LR1/", {"academicStatus": "Deferred", "statusReason": "Approved"}, format="json"),
        }
        for name, run in routes.items():
            with self.subTest(route=name):
                response = run()
                self.assertEqual(response.status_code, 409, response.data)
                self.assertIn("not registered for Special Semester", response.data["error"])
                self.assertEqual((self.status(), self.outcome(self.key)), (ACTIVE, Outcome.NOT_REGISTERED))
        self.assertEqual(self.set_semester(self.key, "LEAVE").status_code, 200)
        self.assertEqual(self.status(), DEFERRED)
        self.assertEqual(self.act("END_LEAVE").status_code, 200)
        self.assertEqual((self.status(), self.outcome(self.key)), (ACTIVE, Outcome.STUDIED))

    def test_a_student_reinstated_during_leave_is_still_on_leave(self):
        self.act("LEAVE", outcome="LEAVE_MEDICAL")
        self.act("TERMINATE", exitReason="FAILED_AND_EXIT")
        back = self.act("REINSTATE")
        self.assertEqual((back.data["displayStatus"], back.data["exitReason"]), ("On semester leave", ""))
        self.assertEqual(self.outcome(self.key), Outcome.LEAVE_MEDICAL)
        self.assertEqual(self.act("END_LEAVE").data["displayStatus"], "Active")
        self.assertEqual(self.outcome(self.key), Outcome.STUDIED)

    def test_a_corrected_graduation_returns_to_leave_when_the_semester_is_leave(self):
        self.assertEqual(len(self.graduate("LR1").data["graduated"]), 1)
        self.assertEqual(self.set_semester(self.key, "LEAVE").status_code, 409)
        self.student.semesters.filter(session=self.key[0], term=self.key[1]).update(outcome="LEAVE")
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post("/api/registry/graduation/correct/", {"matric": "LR1", "reason": "Wrong student"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.status(), DEFERRED)
        self.assertIn("You cannot upload files", Notification.objects.get(recipient=self.student.user, title="You are on semester leave").message)

    def test_saving_the_current_semester_on_the_record_moves_the_status(self):
        student = make_student("LR2", status=DEFERRED)
        semesters_for(student, "Semester I, 2026/2027")
        self.student = student
        response = self.client.patch("/api/registry/students/LR2/", {"semester": "Special Semester, 2026/2027 Session"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((self.status(), response.data["academicStatus"]), (ACTIVE, "Active"))


@FAST
class EveryOrderTests(OfficeActions):
    """Tries the office's actions in every order and checks the two rules after each one."""

    @classmethod
    def setUpTestData(cls):
        cls.office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        cls.now = make_semester(cls.office, *NOW)
        cls.next = make_semester(cls.office, *NEXT, active=False)
        cls.student = make_student("EO1", intake="2025/2026 Semester I")
        semesters_for(cls.student, "Semester I, 2025/2026", "Semester II, 2025/2026", "Semester I, 2026/2027")

    def setUp(self):
        self.client.force_authenticate(self.office)

    def activate(self):
        if AcademicSemester.objects.get(pk=self.next.pk).lifecycle_status == "DRAFT":
            AcademicSemester.objects.filter(pk=self.now.pk).update(lifecycle_status="CLOSED")
            AcademicSemester.objects.filter(pk=self.next.pk).update(lifecycle_status="ACTIVE")
            move_everyone_on(AcademicSemester.objects.get(pk=self.next.pk), self.office)

    def graduate(self):
        body = {"matrics": ["EO1"], "earlyApproved": ["EO1"], "lastSession": NOW[0], "lastTerm": NOW[1]}
        return self.client.post("/api/registry/graduation/graduate/", body, format="json")

    def correct(self):
        return self.client.post("/api/registry/graduation/correct/", {"matric": "EO1", "reason": "Wrong"}, format="json")

    def actions(self):
        yield "leave", lambda: self.act("LEAVE", outcome="LEAVE_MEDICAL")
        yield "end leave", lambda: self.act("END_LEAVE")
        yield "terminate", lambda: self.act("TERMINATE", exitReason="FAILED_AND_EXIT")
        yield "reinstate", lambda: self.act("REINSTATE")
        for key in (NOW, NEXT):
            for outcome in ("STUDIED", "LEAVE", "NOT_REGISTERED"):
                yield f"set {key[1]} {outcome}", lambda key=key, outcome=outcome: self.set_semester(key, outcome)
        yield "graduate", self.graduate
        yield "correct graduation", self.correct
        yield "activate", self.activate

    def state(self):
        student = Student.objects.get(pk=self.student.pk)
        rows = tuple(sorted(student.semesters.values_list("session", "term", "outcome")))
        return student.status, rows, AcademicSemester.objects.get(lifecycle_status="ACTIVE").pk

    def restore(self, state):
        status, rows, active = state
        Student.objects.filter(pk=self.student.pk).update(status=status)
        StudentSemester.objects.filter(student=self.student).delete()
        StudentSemester.objects.bulk_create(
            [StudentSemester(student=self.student, session=session, term=term, outcome=outcome) for session, term, outcome in rows]
        )
        if active == self.next.pk:
            AcademicSemester.objects.filter(pk=self.now.pk).update(lifecycle_status="CLOSED")
            AcademicSemester.objects.filter(pk=self.next.pk).update(lifecycle_status="ACTIVE")
        if status == Student.Status.GRADUATED:
            StudentCompletion.objects.get_or_create(student=self.student, defaults={"last_session": NOW[0], "last_term": NOW[1]})

    def check(self, before, name, after):
        status, rows, active = after
        key = NEXT if active == self.next.pk else NOW
        outcome = dict((row[:2], row[2]) for row in rows).get(key)
        if status == ACTIVE:
            self.assertNotIn(outcome, LEAVE_OUTCOMES)
        if status == DEFERRED:
            self.assertIn(outcome, LEAVE_OUTCOMES)
        if not name.startswith("set ") and name != "graduate":
            for session, term, saved in before[1]:
                if saved == Outcome.NOT_REGISTERED:
                    self.assertIn((session, term, saved), rows)

    def test_status_and_semester_agree_after_every_order(self):
        first = self.state()
        paths, queue = {first: []}, deque([first])
        while queue:
            state = queue.popleft()
            if len(paths[state]) == 4:
                continue
            for name, run in self.actions():
                point = transaction.savepoint()
                self.restore(state)
                response = run()
                after = self.state()
                transaction.savepoint_rollback(point)
                path = [*paths[state], name]
                with self.subTest(path=" > ".join(path)):
                    self.assertTrue(response is None or response.status_code < 500)
                    self.check(state, name, after)
                if after not in paths:
                    paths[after] = path
                    queue.append(after)
        self.assertGreater(len(paths), 50)
