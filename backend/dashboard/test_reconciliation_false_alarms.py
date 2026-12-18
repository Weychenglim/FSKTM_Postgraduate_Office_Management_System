from datetime import timedelta

from accounts.models import Coordinator, User
from appointments import co_supervision
from appointments import test_appointment_lifecycle as lifecycle
from appointments.models import PanelAppointment, PanelRecommendation, SupervisorApplication
from django.utils import timezone
from rest_framework.test import APITestCase


class ReconciliationFalseAlarmTests(APITestCase):
    setUp = lifecycle.AppointmentLifecycleTests.setUp
    _lecturer = lifecycle.AppointmentLifecycleTests._lecturer
    _panel_appointment = lifecycle.AppointmentLifecycleTests._panel_appointment
    _post_end = lifecycle.AppointmentLifecycleTests._post_end

    def issues(self, *types):
        self.client.force_authenticate(self.office)
        response = self.client.get("/api/dashboard/reconciliation/")
        self.assertEqual(response.status_code, 200, response.data)
        return [row for row in response.data["results"] if row["issueType"] in types]

    def test_closed_coordinator_account_is_not_an_open_issue(self):
        holder = self.other_coordinator.lecturer.coordinator
        holder.programme_managed = ""
        holder.save(update_fields=["programme_managed"])
        self.assertEqual(len(self.issues("COORDINATOR_PROGRAMME_MISSING")), 1)
        self.other_coordinator.is_active = False
        self.other_coordinator.save(update_fields=["is_active"])
        self.assertEqual(self.issues("COORDINATOR_PROGRAMME_MISSING"), [])
        holder.delete()
        self.assertEqual(self.issues("COORDINATOR_PROFILE_MISSING"), [])
        User.objects.filter(pk=self.other_coordinator.pk).update(is_active=True)
        self.assertEqual(len(self.issues("COORDINATOR_PROFILE_MISSING")), 1)

    def test_panel_replacement_after_the_member_already_left(self):
        old = self._panel_appointment()
        self.client.force_authenticate(self.supervisor)
        url = "/api/appointments/panel/recommendations/"
        submitted = self.client.post(url, {
            "studentId": self.student.matric_no,
            "recommendedMemberId": self.new_panel.lecturer.staff_no,
            "justification": "Replacement expertise.",
            "replacesAppointmentId": old.pk,
            "replacementReason": "Original member withdrew.",
        }, format="json")
        self.assertEqual(submitted.status_code, 201, submitted.data)
        self.client.force_authenticate(self.new_panel)
        self.assertEqual(self.client.post(f"{url}{submitted.data['id']}/panel-accept/").status_code, 200)
        self.assertEqual(self._post_end("panel", old, self.office).status_code, 200)
        self.client.force_authenticate(self.coordinator)
        approved = self.client.post(f"{url}{submitted.data['id']}/coordinator-approve/")
        self.assertEqual(approved.status_code, 200, approved.data)
        new = PanelAppointment.objects.get(recommendation_id=submitted.data["id"])
        self.assertEqual(new.supersedes_id, old.pk)
        self.assertEqual(self.issues("APPOINTMENT_LINEAGE_INCONSISTENT"), [])

        PanelAppointment.objects.filter(pk=old.pk).update(ended_at=timezone.now() + timedelta(days=2))
        self.assertTrue(self.issues("APPOINTMENT_LINEAGE_INCONSISTENT"))

    def test_waiting_supporting_supervisor_request_needs_a_coordinator(self):
        nomination = co_supervision.nominate(
            actor=self.supervisor, student_id=self.student.pk,
            candidate_id=self.new_supervisor.pk, justification="Shared expertise.")
        co_supervision.decide(nomination_id=nomination.pk, actor=self.new_supervisor, action="accept")
        self.assertEqual(self.issues("PROGRAMME_COORDINATOR_UNAVAILABLE"), [])
        Coordinator.objects.filter(lecturer=self.coordinator.lecturer).update(programme_managed="")
        rows = self.issues("PROGRAMME_COORDINATOR_UNAVAILABLE")
        self.assertEqual([row["programme"] for row in rows], [self.student.programme])


class NewSupervisorAfterClosureTests(APITestCase):
    setUp = lifecycle.AppointmentLifecycleTests.setUp
    _lecturer = lifecycle.AppointmentLifecycleTests._lecturer
    _panel_appointment = lifecycle.AppointmentLifecycleTests._panel_appointment
    _post_end = lifecycle.AppointmentLifecycleTests._post_end

    def approve(self, supervisor):
        application = SupervisorApplication.objects.create(
            student=self.student, academic_semester=self.semester, proposed_supervisor=supervisor,
            research_title="A new direction", research_area="Software Engineering",
            research_abstract="A second application after the first supervision ended.",
            status=SupervisorApplication.Status.PENDING_COORDINATOR, supervisor_decided_at=timezone.now())
        self.client.force_authenticate(self.coordinator)
        return application, self.client.post(
            f"/api/appointments/supervisor/applications/{application.pk}/coordinator-approve/")

    def test_student_with_panel_history_can_get_a_new_supervisor(self):
        panel = self._panel_appointment()
        self.assertEqual(self._post_end("panel", panel, self.office).status_code, 200)
        self.assertEqual(self._post_end("supervisor", self.supervisor_appointment, self.office).status_code, 200)
        application, response = self.approve(self.new_supervisor)
        self.assertEqual(response.status_code, 200, response.data)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.supervisor, self.new_supervisor)
        self.assertEqual(self.profile.proposed_topic, self.application.research_title)
        self.assertTrue(PanelRecommendation.objects.filter(profile=self.profile).exists())
        application.refresh_from_db()
        self.assertEqual(application.status, SupervisorApplication.Status.APPROVED)

    def test_supervisor_who_was_never_appointed_still_blocks(self):
        self._panel_appointment()
        self.profile.supervisor = self._lecturer("stranger@example.test", "OLD-009", supervisor=True)
        self.profile.save(update_fields=["supervisor"])
        self.assertEqual(self._post_end("supervisor", self.supervisor_appointment, self.office).status_code, 200)
        application, response = self.approve(self.new_supervisor)
        self.assertEqual(response.status_code, 409, response.data)
        application.refresh_from_db()
        self.assertEqual(application.status, SupervisorApplication.Status.PENDING_COORDINATOR)
