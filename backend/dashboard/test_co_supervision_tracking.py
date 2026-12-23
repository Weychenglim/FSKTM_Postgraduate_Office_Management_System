from datetime import timedelta
from io import BytesIO

from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APITestCase

from appointments import test_appointment_lifecycle as fixture
from appointments.models import CoSupervisorAppointment, CoSupervisorNomination
from dashboard.actions import build_dashboard_tasks
from dashboard.dossiers import build_student_progress_dossier
from dashboard.reconciliation import detect_reconciliation_issues
from dashboard.reports import build_workflow_report, build_workflow_report_workbook


class CoSupervisionTrackingTests(APITestCase):
    setUp = fixture.AppointmentLifecycleTests.setUp
    _lecturer = fixture.AppointmentLifecycleTests._lecturer
    _panel_appointment = fixture.AppointmentLifecycleTests._panel_appointment

    def nomination(self, **changes):
        values = dict(
            student=self.student,
            primary_appointment=self.supervisor_appointment,
            nominator=self.supervisor,
            candidate=self.new_supervisor,
            academic_semester=self.semester,
            justification="Supporting research expertise",
            submitted_at=timezone.now() - timedelta(days=5),
        )
        values.update(changes)
        return CoSupervisorNomination.objects.create(**values)

    def test_dashboard_actions_include_scoped_waiting_co_supervision(self):
        row = self.nomination()
        actions = build_dashboard_tasks(self.new_supervisor)
        action = next(
            item for item in actions if item["recordType"] == "CO_SUPERVISOR_NOMINATION"
        )
        self.assertEqual(action["recordId"], str(row.pk))
        self.assertEqual(action["waitingOn"], "CO_SUPERVISOR")
        self.assertEqual(action["waitingDays"], 5)
        for actor, group in [(self.supervisor, "waiting"), (self.new_supervisor, "action")]:
            self.client.force_authenticate(actor)
            page = self.client.get("/api/dashboard/tasks/", {"group": group}).data
            self.assertIn(action["id"], [item["id"] for item in page["tasks"]])
        self.assertFalse(
            any(
                item["recordType"] == "CO_SUPERVISOR_NOMINATION"
                for item in build_dashboard_tasks(self.new_panel)
            )
        )
        self.assertFalse(any(item["recordType"] == "CO_SUPERVISOR_NOMINATION" for item in build_dashboard_tasks(self.student_user)))
        self.assertFalse(
            any(
                item["recordType"] == "CO_SUPERVISOR_NOMINATION"
                for item in build_dashboard_tasks(self.other_coordinator)
            )
        )

    def test_delegated_programme_includes_co_supervision_without_widening_filters(self):
        self.office.is_staff = True
        self.office.save(update_fields=["is_staff"])
        row = self.nomination(status="PENDING_COORDINATOR")
        self.client.force_authenticate(user=self.office)
        today = timezone.localdate()
        grant = self.client.post("/api/accounts/coordinator-delegations/", {
            "coordinatorId": self.other_coordinator.pk,
            "programme": self.student.programme,
            "startsOn": str(today), "endsOn": str(today),
            "justification": "Temporary coverage",
        }, format="json")
        self.assertEqual(grant.status_code, 201, grant.data)
        actions = build_dashboard_tasks(self.other_coordinator)
        self.assertTrue(any(
            item["recordType"] == "CO_SUPERVISOR_NOMINATION"
            and item["recordId"] == str(row.pk) for item in actions
        ))
        report = build_workflow_report(self.other_coordinator, {"semester": "all"})
        self.assertTrue(any(
            record["recordType"] == "CO_SUPERVISOR_NOMINATION"
            and record["recordId"] == str(row.pk)
            for record in report["supervisor"]["records"]
        ))
        programme = self.student.programme
        self.student.programme = f"  {programme}  "
        self.student.save(update_fields=["programme"])
        matching = build_workflow_report(self.other_coordinator, {
            "semester": "all", "programme": programme.lower(),
        })
        self.assertTrue(any(
            record["recordType"] == "CO_SUPERVISOR_NOMINATION"
            and record["recordId"] == str(row.pk)
            for record in matching["supervisor"]["records"]
        ))
        narrowed = build_workflow_report(self.other_coordinator, {
            "semester": "all", "programme": "MASTER OF SOFTWARE ENGINEERING",
        })
        self.assertFalse(any(
            record["recordType"] == "CO_SUPERVISOR_NOMINATION"
            for record in narrowed["supervisor"]["records"]
        ))

    def test_report_filters_and_export_include_supporting_role_and_lifecycle(self):
        row = self.nomination(status="APPROVED")
        CoSupervisorAppointment.objects.create(
            nomination=row,
            student=self.student,
            supervisor=self.new_supervisor,
            approved_by=self.coordinator,
            status="ENDED",
            end_outcome="COMPLETED",
            end_reason="Research complete",
            ended_at=timezone.now(),
            ended_by=self.office,
        )
        report = build_workflow_report(self.office, {"semester": "all"})
        supporting = [
            record
            for record in report["supervisor"]["records"]
            if record["recordType"] == "CO_SUPERVISOR_NOMINATION"
        ]
        self.assertEqual(len(supporting), 1)
        self.assertEqual(supporting[0]["appointmentOutcome"], "COMPLETED")
        self.assertEqual(supporting[0]["appointmentEndReason"], "Research complete")
        self.assertEqual(supporting[0]["supervisionRole"], "CO_SUPERVISOR")
        workbook = load_workbook(BytesIO(build_workflow_report_workbook(report)))
        sheet = workbook["Supervisor"]
        rows = list(sheet.values)
        self.assertIn("Supervision Role", rows[0])
        self.assertTrue(any("CO_SUPERVISOR" in values for values in rows[1:]))
        foreign = build_workflow_report(self.other_coordinator, {"semester": "all"})
        self.assertFalse(
            any(
                record["recordType"] == "CO_SUPERVISOR_NOMINATION"
                for record in foreign["supervisor"]["records"]
            )
        )
        excluded = build_workflow_report(
            self.office,
            {"semester": "all", "startDate": timezone.localdate().isoformat()},
        )
        self.assertFalse(
            any(
                record["recordType"] == "CO_SUPERVISOR_NOMINATION"
                for record in excluded["supervisor"]["records"]
            )
        )

    def test_dossier_includes_team_without_granting_supporting_internal_access(self):
        row = self.nomination(status="APPROVED")
        CoSupervisorAppointment.objects.create(
            nomination=row,
            student=self.student,
            supervisor=self.new_supervisor,
            approved_by=self.coordinator,
        )
        dossier = build_student_progress_dossier(self.office, self.student.matric_no)
        self.assertEqual(
            dossier["supervisoryTeam"]["appointments"][0]["supervisor"]["id"],
            self.new_supervisor.pk,
        )
        self.client.force_authenticate(user=self.new_supervisor)
        self.assertEqual(
            self.client.get(
                f"/api/dashboard/progress/{self.student.matric_no}/"
            ).status_code,
            404,
        )

    def test_reconciliation_reports_missing_approval_handoff_as_review_only(self):
        row = self.nomination(status="APPROVED")
        issues = [
            issue
            for issue in detect_reconciliation_issues()
            if issue.record_type == "CO_SUPERVISOR_NOMINATION"
        ]
        issue = next(issue for issue in issues if issue.record_id == str(row.pk))
        self.assertEqual(issue.repairability, "REVIEW_REQUIRED")
        self.assertEqual(issue.issue_type, "CO_SUPERVISOR_HANDOFF_MISSING")

    def test_recovery_allows_the_approved_current_primary_replacement(self):
        from appointments.models import AppointmentWorkflowEvent, SupervisorApplication
        row = SupervisorApplication.objects.create(student=self.student, academic_semester=self.semester,
            proposed_supervisor=self.new_supervisor, replaces_appointment=self.supervisor_appointment,
            replacement_reason='Approved replacement', status='APPROVED', coordinator_decided_at=timezone.now(),
            research_title=self.profile.proposed_topic, research_area='AI', research_abstract='Approved')
        for actor, action, state in [(self.office, 'SUBMIT', 'SUBMITTED_TO_SUPERVISOR'),
                                     (self.coordinator, 'COORDINATOR_APPROVE', 'APPROVED')]:
            AppointmentWorkflowEvent.objects.create(supervisor_application=row, actor=actor,
                actor_role=actor.role, action=action, new_status=state)
        issue = next(i for i in detect_reconciliation_issues() if i.issue_type == 'SUPERVISOR_HANDOFF_INCOMPLETE')
        self.assertEqual(issue.repairability, 'REPAIRABLE')
        self.client.force_authenticate(user=self.office)
        result = self.client.post(f'/api/dashboard/reconciliation/issues/{issue.issue_id}/apply/', {
            'resolution': {'action': 'COMPLETE_SUPERVISOR_HANDOFF'},
            'expectedFingerprint': issue.fingerprint, 'reason': 'Verified replacement'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(row.appointment.supersedes_id, self.supervisor_appointment.pk)

    def test_verified_supporting_approval_can_recover_a_missing_appointment(self):
        from appointments.models import AppointmentWorkflowEvent
        row = self.nomination(status='APPROVED', candidate_decided_at=timezone.now(), coordinator_decided_at=timezone.now())
        AppointmentWorkflowEvent.objects.create(co_supervisor_nomination=row, actor=self.coordinator,
            actor_role=self.coordinator.role, action='APPROVE', previous_status='PENDING_COORDINATOR', new_status='APPROVED')
        self.client.force_authenticate(user=self.office)
        issue = next(i for i in detect_reconciliation_issues() if i.issue_type == 'CO_SUPERVISOR_HANDOFF_MISSING')
        url = f'/api/dashboard/reconciliation/issues/{issue.issue_id}/apply/'
        payload = {'resolution': {'action': 'COMPLETE_CO_SUPERVISOR_HANDOFF'},
                   'expectedFingerprint': issue.fingerprint, 'reason': 'Verified approval'}
        result = self.client.post(url, payload, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(CoSupervisorAppointment.objects.get(nomination=row).approved_by, self.coordinator)
        self.assertEqual(self.client.post(url, payload, format='json').status_code, 409)

    def test_reconciliation_detects_corrupt_team_and_panel_overlap(self):
        row = self.nomination(status="APPROVED")
        appointment = CoSupervisorAppointment.objects.create(
            nomination=row,
            student=self.student,
            supervisor=self.panel,
            approved_by=self.coordinator,
        )
        self._panel_appointment()
        issues = [
            issue
            for issue in detect_reconciliation_issues()
            if issue.record_type == "CO_SUPERVISOR_APPOINTMENT"
            and issue.record_id == str(appointment.pk)
        ]
        self.assertTrue(
            any(
                issue.issue_type == "CO_SUPERVISOR_RECORD_INCONSISTENT"
                for issue in issues
            )
        )
        self.assertTrue(
            any(issue.issue_type == "CO_SUPERVISOR_PANEL_OVERLAP" for issue in issues)
        )
        self.assertTrue(
            all(issue.repairability == "REVIEW_REQUIRED" for issue in issues)
        )
