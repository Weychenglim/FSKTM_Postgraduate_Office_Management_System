from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from accounts.test_compound_lifecycle_acceptance import CompoundLifecycleFixture
from announcements.connected_reminders import marks_notices
from appointments.models import ResearchAmendment
from appointments.research_amendments import snapshot
from dashboard.reconciliation import detect_reconciliation_issues
from marks.completion_windows import task_access, task_window_active
from marks.models import EvaluationTask
from marks.test_write_helpers import submission_payload

REQUESTS = "/api/appointments/research-amendments/"


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class LeavingLecturerWorkTests(CompoundLifecycleFixture, APITestCase):
    def task_issues(self, task):
        return [
            issue.issue_type for issue in detect_reconciliation_issues()
            if issue.record_type == "EVALUATION_TASK" and issue.record_id == str(task.pk)
        ]

    def test_unfinished_marks_stay_with_a_leaving_evaluator(self):
        task = self.draft()
        self.window(task)
        self.lecturer_transition(self.panel, "RETIRING")
        task = EvaluationTask.objects.get(pk=task.pk)

        self.assertEqual(self.task_issues(task), [])
        self.assertTrue(task_access(task)["canEdit"])
        self.assertIsNotNone(task_window_active(task))
        self.assertIn(self.panel.pk, [row["recipient"].pk for row in marks_notices(timezone.now(), 30)])
        self.post(self.panel, f"/api/marks/tasks/{task.pk}/submit/", submission_payload(task))
        self.assertEqual(self.task_issues(task), [])

    def test_a_leaving_evaluator_keeps_the_task_when_the_student_returns(self):
        task = self.draft()
        self.transition("DEFERRED")
        self.lecturer_transition(self.panel, "RETIRING")
        self.return_to_study()
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "ACTIVE")
        self.assertEqual(self.task_issues(task), [])

    def test_a_leaving_supervisor_decides_a_waiting_research_change(self):
        amendment = self.amendment()
        self.lecturer_transition(self.supervisor, "RETIRING")
        self.supervisor = User.objects.get(pk=self.supervisor.pk)

        self.assertEqual([row["id"] for row in self.get(self.supervisor, REQUESTS).data["requests"]], [amendment.pk])
        self.assertTrue(self.get(self.supervisor, f"{REQUESTS}{amendment.pk}/").data["canDecide"])
        self.post(self.supervisor, f"{REQUESTS}{amendment.pk}/decision/", {"decision": "APPROVE", "expectedStatus": "PENDING_SUPERVISOR"})
        amendment.refresh_from_db()
        self.profile.refresh_from_db()
        self.assertEqual(amendment.status, ResearchAmendment.Status.APPROVED)
        self.assertEqual(snapshot(self.profile)["title"], "Proposed research amendment")

    def test_a_retired_lecturer_decides_nothing(self):
        amendment = self.amendment()
        self.supervisor.lecturer.lifecycle_status = "RETIRED"
        self.supervisor.lecturer.save(update_fields=["lifecycle_status"])
        self.get(self.supervisor, f"{REQUESTS}{amendment.pk}/", 404)
