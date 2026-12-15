from unittest.mock import patch

from django.db import DatabaseError
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.test_compound_lifecycle_acceptance import CompoundLifecycleFixture
from .completion_windows import task_access
from .models import EvaluationTaskLifecycleAudit


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class AccountRestorationTests(CompoundLifecycleFixture, APITestCase):
    def update_account(self, status, **changes):
        self.client.force_authenticate(self.office)
        response = self.client.patch(
            f"/api/registry/students/{self.student.matric_no}/",
            {"accountStatus": status, **changes}, format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

    def suspended_on_leave(self):
        task = self.draft()
        self.transition("DEFERRED")
        self.update_account("Suspended")
        return task

    def test_restore_after_return_resumes_draft_once_and_preserves_submissions(self):
        task = self.suspended_on_leave()
        marks = self.marks_snapshot()
        self.return_to_study()
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "PAUSED")
        self.update_account("Verified")
        self.update_account("Verified")
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "ACTIVE")
        self.assertTrue(task_access(task)["canEdit"])
        self.assertEqual(self.marks_snapshot(), marks)
        self.assertEqual(task.lifecycle_audits.get(action="RESUMED").actor, self.office)

    def test_combined_return_and_account_restoration_resumes_draft(self):
        task = self.suspended_on_leave()
        self.update_account("Verified", academicStatus="Active", statusReason="Returned")
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "ACTIVE")

    def test_restoring_access_during_leave_does_not_resume(self):
        task = self.suspended_on_leave()
        self.update_account("Verified")
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "PAUSED")
        self.assertFalse(task.lifecycle_audits.filter(action="RESUMED").exists())

    def test_restoration_respects_pending_stage_review(self):
        task = self.suspended_on_leave()
        self.return_to_study()
        EvaluationTaskLifecycleAudit.objects.create(
            task=task, actor=self.office, action="STAGE_REVIEW", reason="Review registration",
        )
        self.update_account("Verified")
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "PAUSED")

    def test_ended_panel_never_regains_draft_on_restoration(self):
        task = self.suspended_on_leave()
        self.return_to_study()
        self.post(self.office, f"/api/appointments/panel/appointments/{self.panel_appointment.pk}/end/",
                  {"outcome": "OTHER", "reason": "Panel assignment ended"})
        self.update_account("Verified")
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, "RETIRED")
        self.assertFalse(task_access(task)["canEdit"])
        self.assertFalse(task.lifecycle_audits.filter(action="RESUMED").exists())

    def test_failed_resume_audit_rolls_back_registry_access_change(self):
        task = self.suspended_on_leave()
        self.return_to_study()
        with patch.object(EvaluationTaskLifecycleAudit.objects, "create", side_effect=DatabaseError("audit unavailable")):
            with self.assertRaises(DatabaseError):
                self.update_account("Verified")
        task.refresh_from_db()
        self.student_user.refresh_from_db()
        self.assertFalse(self.student_user.is_active)
        self.assertEqual(task.lifecycle_status, "PAUSED")
