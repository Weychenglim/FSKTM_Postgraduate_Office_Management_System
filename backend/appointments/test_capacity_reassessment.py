from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import CoordinatorDelegation
from academics.models import AcademicSemester

from . import test_appointment_lifecycle as fixtures
from .models import CapacityReassessmentEvent, SupervisorApplication
from .supervisor_handoff import SupervisorApprovalConflict, approve_supervisor_application


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class CapacityReassessmentHistoryTests(APITestCase):
    _lecturer = fixtures.AppointmentLifecycleTests._lecturer
    url = "/api/appointments/capacity-reassessments/"

    def setUp(self):
        fixtures.AppointmentLifecycleTests.setUp(self)
        self.office.is_staff = False
        self.office.save(update_fields=["is_staff"])
        self.client.force_authenticate(self.office)

    def historical_request(self, *, status="EXPIRED"):
        return SupervisorApplication.objects.create(
            student=self.student, proposed_supervisor=self.new_supervisor,
            academic_semester=self.semester, status=status,
            replaces_appointment=self.supervisor_appointment,
        )

    def add_grant(self, row):
        return CapacityReassessmentEvent.objects.create(
            supervisor_application=row, actor=self.office, actor_role=self.office.role,
            actor_name=self.office.full_name, action="GRANTED", target_semester=self.semester,
            reason="Recorded before semester expiry was introduced", request_status="PENDING_COORDINATOR",
        )

    def test_office_reads_history_without_write_actions(self):
        self.assertEqual(self.client.get(self.url).data["requests"], [])
        row = self.historical_request()
        grant = self.add_grant(row)
        self.assertEqual(self.client.get(self.url).data["requests"][0]["history"][0]["id"], grant.pk)
        for action in ("authorize", "revoke"):
            response = self.client.post(f"{self.url}SUPERVISOR/{row.pk}/{action}/")
            self.assertEqual(response.status_code, 409)
        self.assertEqual(row.capacity_reassessments.count(), 1)

    def test_read_scope_includes_acting_coordinator_and_remains_staff_only(self):
        self.add_grant(self.historical_request())
        self.client.force_authenticate(self.other_coordinator)
        self.assertEqual(self.client.get(self.url).data["requests"], [])
        CoordinatorDelegation.objects.create(
            coordinator=self.other_coordinator, programme=self.student.programme,
            starts_on=timezone.localdate(), ends_on=timezone.localdate(),
            justification="Cover", granted_by=self.office,
        )
        self.assertEqual(len(self.client.get(self.url).data["requests"]), 1)
        for actor in (self.student_user, self.new_supervisor):
            self.client.force_authenticate(actor)
            self.assertEqual(self.client.get(self.url).status_code, 403)
            self.assertEqual(self.client.options(self.url).status_code, 403)

    def test_historical_grant_cannot_approve_a_closed_semester_request(self):
        row = self.historical_request(status="PENDING_COORDINATOR")
        self.add_grant(row)
        AcademicSemester.objects.filter(pk=self.semester.pk).update(lifecycle_status="CLOSED")
        with self.assertRaisesMessage(SupervisorApprovalConflict, "request semester is closed"):
            approve_supervisor_application(application_id=row.pk, actor=self.coordinator)
        row.refresh_from_db()
        self.assertEqual(row.status, "PENDING_COORDINATOR")
        self.assertEqual(row.capacity_reassessments.count(), 1)
