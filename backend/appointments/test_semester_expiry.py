from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from importlib import import_module
from types import SimpleNamespace

from django.db import close_old_connections, connection, connections, transaction
from django.db.migrations.loader import MigrationLoader
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase, APITransactionTestCase

from academics.capacity import capacity_plan_workloads, capacity_workload_counts
from academics.models import AcademicSemester
from academics.test_capacity_helpers import publish_test_capacity_plan
from accounts.models import Panel, Supervisor
from announcements.models import Notification

from . import test_appointment_lifecycle as fixtures
from .models import CoSupervisorNomination, PanelRecommendation, SupervisorApplication


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class SemesterExpiryTests(APITestCase):
    _lecturer = fixtures.AppointmentLifecycleTests._lecturer

    def setUp(self):
        fixtures.AppointmentLifecycleTests.setUp(self)
        self.client.force_authenticate(self.office)
        self.primary = SupervisorApplication.objects.create(
            student=self.student, proposed_supervisor=self.new_supervisor,
            academic_semester=self.semester, status="PENDING_COORDINATOR",
            replaces_appointment=self.supervisor_appointment,
        )
        self.supporting = CoSupervisorNomination.objects.create(
            student=self.student, primary_appointment=self.supervisor_appointment,
            nominator=self.supervisor, candidate=self.new_supervisor,
            academic_semester=self.semester, status="SUBMITTED_TO_CO_SUPERVISOR",
        )
        self.recommendation = PanelRecommendation.objects.create(
            profile=self.profile, supervisor=self.supervisor, recommended_member=self.panel,
            academic_semester=self.semester, status="PENDING_COORDINATOR",
        )

    def test_pending_requests_use_same_corrected_name_in_expiry_preview(self):
        from .semester_expiry import expiry_preview
        self.student_user.full_name = "Zara Idris"
        self.student_user.save(update_fields=["full_name"])
        rows = expiry_preview(self.semester)
        self.assertEqual(len(rows), 3)
        self.assertEqual({row["student"] for row in rows}, {"Zara Idris"})

    def transition(self, semester, preview, action):
        url = f"/api/academics/semesters/{semester.pk}"
        response = self.client.get(f"{url}/{preview}/")
        self.assertEqual(response.status_code, 200, response.data)
        return self.client.post(
            f"{url}/{action}/",
            {"reason": "End of semester", "previewToken": response.data["previewToken"]},
            format="json",
        )

    def test_direct_close_expires_all_requests_and_keeps_approved_appointment(self):
        response = self.transition(self.semester, "closure-preview", "close")
        self.assertEqual(response.status_code, 200, response.data)
        for request in (self.primary, self.supporting, self.recommendation):
            request.refresh_from_db()
            self.assertEqual(request.status, "EXPIRED")
            self.assertEqual(request.workflow_events.get(action="SEMESTER_EXPIRED").new_status, "EXPIRED")
        self.assertEqual(
            self.primary.workflow_events.get(action="SEMESTER_EXPIRED").previous_status,
            "PENDING_COORDINATOR",
        )
        self.supervisor_appointment.refresh_from_db()
        self.assertEqual(self.supervisor_appointment.status, "ACTIVE")
        recipients = Notification.objects.filter(
            event_key=f"supervisor:{self.primary.pk}:semester-expired",
        ).values_list("recipient_id", flat=True)
        self.assertEqual(set(recipients), {self.student_user.pk, self.new_supervisor.pk, self.coordinator.pk})
        workloads = capacity_workload_counts([self.new_supervisor.pk, self.panel.pk])
        self.assertFalse(workloads["supervisorReservations"])
        self.assertFalse(workloads["panelReservations"])
        self.client.force_authenticate(self.coordinator)
        decision = self.client.post(
            f"/api/appointments/supervisor/applications/{self.primary.pk}/coordinator-approve/",
        )
        self.assertEqual(decision.status_code, 409)
        history = self.client.get("/api/appointments/supervisor/coordinator-history/")
        self.assertTrue(any(row["id"] == self.primary.pk and row["status"] == "EXPIRED" for row in history.data))

    def test_handover_expires_outgoing_requests_and_forecasts_reservation_release(self):
        today = timezone.localdate()
        self.semester.ends_on = today - timedelta(days=1)
        self.semester.save(update_fields=["ends_on"])
        target = AcademicSemester.objects.create(
            code="EXPIRY-NEXT", academic_session=self.semester.academic_session,
            term=AcademicSemester.Term.SEMESTER_II, starts_on=today,
            ends_on=today + timedelta(days=90), created_by=self.office,
        )
        self.assertFalse(capacity_plan_workloads(target, [self.new_supervisor.pk])["supervisorReservations"])
        Supervisor.objects.filter(pk=self.new_supervisor.pk).update(max_supervisees=0)
        Panel.objects.filter(pk=self.panel.pk).update(max_appointments=0)
        publish_test_capacity_plan(target, self.office)
        response = self.transition(target, "handover-preview", "activate")
        self.assertEqual(response.status_code, 200, response.data)
        self.primary.refresh_from_db()
        self.assertEqual(self.primary.status, "EXPIRED")

    def test_handover_rechecks_reservations_that_became_approved_appointments(self):
        today = timezone.localdate()
        self.semester.ends_on = today - timedelta(days=1)
        self.semester.save(update_fields=["ends_on"])
        target = AcademicSemester.objects.create(
            code="EXPIRY-LATE", academic_session=self.semester.academic_session,
            term=AcademicSemester.Term.SEMESTER_II, starts_on=today,
            ends_on=today + timedelta(days=90), created_by=self.office,
        )
        Supervisor.objects.filter(pk=self.new_supervisor.pk).update(max_supervisees=0)
        publish_test_capacity_plan(target, self.office)
        self.supporting.status = "REJECTED_BY_CO_SUPERVISOR"
        self.supporting.save(update_fields=["status"])

        self.client.force_authenticate(self.coordinator)
        approved = self.client.post(
            f"/api/appointments/supervisor/applications/{self.primary.pk}/coordinator-approve/",
        )
        self.assertEqual(approved.status_code, 200, approved.data)
        self.client.force_authenticate(self.office)
        blocked = self.transition(target, "handover-preview", "activate")
        self.assertEqual(blocked.status_code, 409, blocked.data)
        self.assertIn("below committed workload", blocked.data["error"])
        self.semester.refresh_from_db()
        self.assertEqual(self.semester.lifecycle_status, "ACTIVE")

    def test_expiry_does_not_notify_coordinator_for_mismatched_panel_programme(self):
        self.profile.programme = "MASTER OF SOFTWARE ENGINEERING"
        self.profile.save(update_fields=["programme"])
        response = self.transition(self.semester, "closure-preview", "close")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(Notification.objects.filter(
            recipient__in=[self.other_coordinator, self.coordinator],
            event_key=f"panel:{self.recommendation.pk}:semester-expired",
        ).exists())

    def test_preview_contains_waiting_stage_and_rejects_a_changed_request(self):
        url = f"/api/academics/semesters/{self.semester.pk}"
        preview = self.client.get(f"{url}/closure-preview/").data
        self.assertIn(
            ("Supervisor", "PENDING_COORDINATOR"),
            [(item["kind"], item["status"]) for item in preview["expiringAppointments"]],
        )
        self.primary.status = "REJECTED_BY_COORDINATOR"
        self.primary.save(update_fields=["status"])
        response = self.client.post(
            f"{url}/close/",
            {"reason": "Reviewed older list", "previewToken": preview["previewToken"]},
            format="json",
        )
        self.assertEqual(response.status_code, 409)

    def test_migration_expires_existing_requests_in_closed_semesters(self):
        AcademicSemester.objects.filter(pk=self.semester.pk).update(lifecycle_status="CLOSED")
        name = "0023_expire_semester_requests"
        migration = import_module(f"appointments.migrations.{name}")
        historical = MigrationLoader(connection).project_state([("appointments", name)]).apps
        for _ in range(2):
            migration.expire_existing_requests(historical, SimpleNamespace(connection=connection))
        self.primary.refresh_from_db()
        self.application.refresh_from_db()
        self.assertEqual(self.primary.status, "EXPIRED")
        self.assertEqual(self.application.status, "APPROVED")
        self.assertEqual(self.primary.workflow_events.filter(action="SEMESTER_EXPIRED").count(), 1)
        recipients = Notification.objects.filter(
            event_key=f"supervisor:{self.primary.pk}:semester-expired",
        ).values_list("recipient_id", flat=True)
        self.assertCountEqual(recipients, [self.student_user.pk, self.new_supervisor.pk, self.coordinator.pk])

    def test_closed_request_cannot_receive_new_reassessment(self):
        AcademicSemester.objects.filter(pk=self.semester.pk).update(lifecycle_status="CLOSED")
        response = self.client.post(
            f"/api/appointments/capacity-reassessments/SUPERVISOR/{self.primary.pk}/authorize/",
            {"reason": "Late review", "expectedStatus": self.primary.status,
             "expectedEventId": None, "expectedAuthorizationId": None,
             "expectedActiveSemesterId": self.semester.pk},
            format="json",
        )
        self.assertEqual(response.status_code, 409)
        self.assertIn("retired", response.data["error"])


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class SemesterExpiryConcurrencyTests(APITransactionTestCase):
    _lecturer = fixtures.AppointmentLifecycleTests._lecturer
    setUp = SemesterExpiryTests.setUp

    def test_approval_waiting_for_semester_close_cannot_revive_expired_request(self):
        from academics.services import close_semester, lock_academic_semesters
        from marks.closure_preview import semester_closure_preview
        from .supervisor_handoff import SupervisorApprovalConflict, approve_supervisor_application

        ready = Event()

        def try_approval():
            close_old_connections()
            try:
                ready.set()
                return approve_supervisor_application(
                    application_id=self.primary.pk, actor=self.coordinator,
                )
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                lock_academic_semesters([self.semester.pk])
                approval = executor.submit(try_approval)
                self.assertTrue(ready.wait(timeout=5))
                preview = semester_closure_preview(self.semester)
                close_semester(
                    self.semester, actor=self.office, reason="Official close",
                    preview_token=preview["previewToken"],
                )
            with self.assertRaises(SupervisorApprovalConflict):
                approval.result(timeout=10)
        self.primary.refresh_from_db()
        self.assertEqual(self.primary.status, "EXPIRED")
