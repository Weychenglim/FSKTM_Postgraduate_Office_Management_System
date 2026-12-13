from unittest.mock import patch

from django.utils import timezone
from rest_framework.test import APITestCase

from dashboard import test_reconciliation as reconciliation
from . import test_appointment_lifecycle as lifecycle
from . import test_co_supervision as supporting
from .models import (
    AppointmentWorkflowEvent, CoSupervisorNomination, PanelAppointment, PanelRecommendation,
    SupervisorApplication, SupervisorAppointment,
)


class HandoffIntegrityTests(APITestCase):
    setUp = supporting.CoSupervisionTests.setUp
    _lecturer = supporting.CoSupervisionTests._lecturer
    nominate = supporting.CoSupervisionTests.nominate
    activate = supporting.CoSupervisionTests.activate
    decide = supporting.CoSupervisionTests.decide
    _post_end = lifecycle.AppointmentLifecycleTests._post_end
    _panel_appointment = lifecycle.AppointmentLifecycleTests._panel_appointment
    issue = reconciliation.WorkflowReconciliationApiTests.issue
    apply_issue = reconciliation.WorkflowReconciliationApiTests.apply_issue

    def panel_request(self, status="PENDING_COORDINATOR"):
        return PanelRecommendation.objects.create(
            profile=self.profile, supervisor=self.supervisor, recommended_member=self.panel,
            academic_semester=self.semester, status=status,
        )

    def replacement(self, candidate=None):
        return SupervisorApplication.objects.create(
            student=self.student, proposed_supervisor=candidate or self.new_supervisor,
            replaces_appointment=self.supervisor_appointment, replacement_reason="Faculty decision",
            academic_semester=self.semester, status="PENDING_COORDINATOR",
        )

    def missing_handoff(self, row, actor=None):
        panel = isinstance(row, PanelRecommendation)
        row.status = "APPROVED"
        row.coordinator_decided_at = timezone.now()
        row.save()
        AppointmentWorkflowEvent.objects.create(
            actor=actor or self.coordinator, actor_role="COORDINATOR", action="COORDINATOR_APPROVE",
            previous_status="PENDING_COORDINATOR", new_status="APPROVED",
            panel_recommendation=row if panel else None,
            supervisor_application=None if panel else row,
        )
        self.client.force_authenticate(self.office)
        kind = "PANEL" if panel else "SUPERVISOR"
        return self.issue(f"{kind}_HANDOFF_INCOMPLETE", record_id=row.pk)

    def test_primary_closure_cancels_pending_review_with_audit(self):
        row = self.panel_request("SUBMITTED_TO_PANEL")
        response = self._post_end("supervisor", self.supervisor_appointment, self.office)
        self.assertEqual(response.status_code, 200, response.data)
        row.refresh_from_db()
        self.assertEqual(row.status, "CANCELLED_BY_SUPERVISOR")
        self.assertIsNotNone(row.cancelled_at)
        event = row.workflow_events.get()
        self.assertEqual(event.previous_status, "SUBMITTED_TO_PANEL")
        self.assertEqual(event.actor, self.office)

    def test_primary_closure_preserves_confirmed_panel(self):
        panel = self._panel_appointment()
        response = self._post_end("supervisor", self.supervisor_appointment, self.office)
        self.assertEqual(response.status_code, 200, response.data)
        panel.refresh_from_db()
        self.assertEqual(panel.status, "ACTIVE")
        self.assertEqual(panel.recommendation.status, "APPROVED")

    def test_recovered_replacement_cancels_pending_coordinator_review(self):
        row = self.panel_request()
        issue = self.missing_handoff(self.replacement())
        result = self.apply_issue(issue, {"action": "COMPLETE_SUPERVISOR_HANDOFF"})
        self.assertEqual(result.status_code, 200, result.data)
        row.refresh_from_db()
        self.assertEqual(row.status, "CANCELLED_BY_SUPERVISOR")
        self.assertEqual(row.workflow_events.get().action, "SYSTEM_CANCEL_SUPERVISOR_REPLACED")

    def test_orphan_cannot_advance_at_either_stage(self):
        SupervisorAppointment.objects.filter(pk=self.supervisor_appointment.pk).update(status="ENDED")
        row = self.panel_request("SUBMITTED_TO_PANEL")
        for stage, actor, action in [
            ("SUBMITTED_TO_PANEL", self.panel, "panel-accept"),
            ("PENDING_COORDINATOR", self.coordinator, "coordinator-approve"),
        ]:
            with self.subTest(stage=stage):
                row.status = stage
                row.save()
                self.client.force_authenticate(actor)
                response = self.client.post(f"/api/appointments/panel/recommendations/{row.pk}/{action}/")
                self.assertEqual(response.status_code, 409, response.data)
                self.assertFalse(row.workflow_events.exists())
                self.assertFalse(PanelAppointment.objects.exists())

    def test_active_supporting_supervisor_cannot_recover_panel_role(self):
        self.activate(self.panel)
        issue = self.missing_handoff(self.panel_request())
        response = self.apply_issue(issue, {"action": "COMPLETE_PANEL_HANDOFF"})
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")
        self.assertIn("co-supervisor", str(issue["dependencies"]))
        self.assertFalse(PanelAppointment.objects.exists())

    def test_pending_supporting_nominee_cannot_recover_primary_role(self):
        self.assertEqual(self.nominate().status_code, 201)
        issue = self.missing_handoff(self.replacement())
        response = self.apply_issue(issue, {"action": "COMPLETE_SUPERVISOR_HANDOFF"})
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.supervisor_id, self.supervisor.pk)
        self.assertEqual(SupervisorAppointment.objects.get(status="ACTIVE"), self.supervisor_appointment)

    def test_profile_programme_cannot_authorize_recovery(self):
        self.profile.programme = self.other_coordinator.lecturer.coordinator.programme_managed
        self.profile.save()
        issue = self.missing_handoff(self.panel_request(), self.other_coordinator)
        response = self.apply_issue(issue, {"action": "COMPLETE_PANEL_HANDOFF"})
        self.assertEqual(response.status_code, 409, response.data)
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")
        self.assertFalse(PanelAppointment.objects.exists())

    def test_recovery_requires_current_profile_supervisor(self):
        self.profile.supervisor = self.new_supervisor
        self.profile.save()
        issue = self.missing_handoff(self.panel_request())
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")

    def test_panel_recovery_preview_flags_pending_primary_role(self):
        self.replacement(self.panel)
        issue = self.missing_handoff(self.panel_request())
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")
        self.assertIn("primary", str(issue["dependencies"]))

    def test_primary_recovery_preview_flags_pending_panel_role(self):
        self.panel_request()
        issue = self.missing_handoff(self.replacement(self.panel))
        self.assertEqual(issue["repairability"], "REVIEW_REQUIRED")
        self.assertIn("Panel", str(issue["dependencies"]))

    def test_panel_recovery_rechecks_role_after_preview(self):
        issue = self.missing_handoff(self.panel_request())
        self.assertEqual(issue["repairability"], "REPAIRABLE")

        def competing_nomination():
            CoSupervisorNomination.objects.create(
                student=self.student, candidate=self.panel, nominator=self.supervisor,
                primary_appointment=self.supervisor_appointment, academic_semester=self.semester,
                justification="Additional subject expertise.",
            )

        with patch("appointments.capacity_reassessment.lock_policy_semesters", side_effect=competing_nomination):
            response = self.apply_issue(issue, {"action": "COMPLETE_PANEL_HANDOFF"})
        self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(PanelAppointment.objects.exists())

    def test_panel_recovery_rechecks_programme_after_preview(self):
        issue = self.missing_handoff(self.panel_request())
        self.assertEqual(issue["repairability"], "REPAIRABLE")

        def change_programme():
            self.profile.programme = self.other_coordinator.lecturer.coordinator.programme_managed
            self.profile.save(update_fields=["programme"])

        with patch("appointments.capacity_reassessment.lock_policy_semesters", side_effect=change_programme):
            response = self.apply_issue(issue, {"action": "COMPLETE_PANEL_HANDOFF"})
        self.assertEqual(response.status_code, 409, response.data)
        self.assertFalse(PanelAppointment.objects.exists())
