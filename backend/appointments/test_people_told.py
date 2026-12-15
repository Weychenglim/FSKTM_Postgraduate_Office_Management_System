"""Who hears about an ended appointment or a cancelled request, and who is shown as supervising now."""
from unittest.mock import patch

from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.participant_lifecycle import cancel_pending_work
from announcements.models import Notification

from . import research_amendments, serializers, views
from . import test_appointment_lifecycle as fixture
from .models import PanelRecommendation, ResearchAmendment, SupervisorApplication, SupervisorAppointment


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class PeopleToldTests(APITestCase):
    setUp = fixture.AppointmentLifecycleTests.setUp
    _lecturer = fixture.AppointmentLifecycleTests._lecturer
    _panel_appointment = fixture.AppointmentLifecycleTests._panel_appointment
    _post_end = fixture.AppointmentLifecycleTests._post_end

    def told(self, title):
        return {note.recipient: note.summary for note in Notification.objects.filter(title=title)}

    def nominate(self, member=None, status=PanelRecommendation.Status.SUBMITTED_TO_PANEL):
        return PanelRecommendation.objects.create(
            profile=self.profile, academic_semester=self.semester, supervisor=self.supervisor,
            recommended_member=member or self.panel, status=status,
        )

    def get(self, user, path, **params):
        self.client.force_authenticate(user)
        response = self.client.get(f"/api/{path}", params)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_both_sides_hear_that_an_appointment_ended(self):
        panel = self._panel_appointment()
        self.assertEqual(self._post_end("panel", panel, self.office).status_code, 200)
        self.assertEqual(self.told("Panel appointment ended"), {
            self.panel: "Lifecycle Student: Withdrawn.", self.student_user: "PANEL-001's panel appointment has ended.",
        })
        self.nominate()
        self.assertEqual(self._post_end("supervisor", self.supervisor_appointment, self.office).status_code, 200)
        self.assertEqual(self.told("Supervisor appointment ended"), {
            self.supervisor: "Lifecycle Student: Withdrawn.", self.student_user: "OLD-001's supervisor appointment has ended.",
        })
        self.assertEqual(set(self.told("Panel recommendation cancelled")), {self.panel, self.supervisor})

    def test_ended_notice_opens_only_the_participants_exact_public_record(self):
        for kind, row, lecturer in [
            ("panel", self._panel_appointment(), self.panel),
            ("supervisor", self.supervisor_appointment, self.supervisor),
        ]:
            path = f"appointments/{kind}/appointments/{row.pk}/ended/"
            self.client.force_authenticate(self.student_user)
            self.assertEqual(self.client.get(f"/api/{path}").status_code, 404)
            self.assertEqual(self._post_end(kind, row, self.office).status_code, 200)
            for user in (self.student_user, lecturer):
                note = Notification.objects.get(recipient=user, event_key=f"{kind}-appointment:{row.pk}:ended")
                self.assertEqual((note.record_type, note.record_id), (f"{kind.upper()}_APPOINTMENT", str(row.pk)))
                data = self.get(user, path)
                self.assertEqual(set(data), {"appointmentId", "appointmentDate", "endedAt", "studentName", "lecturerName"})
                self.assertEqual(data["appointmentId"], row.pk)
                self.assertEqual(data["lecturerName"], lecturer.full_name)
                self.assertEqual(data["studentName"], self.student_user.full_name)
                self.assertTrue(data["endedAt"])
            self.client.force_authenticate(self.new_panel)
            self.assertEqual(self.client.get(f"/api/{path}").status_code, 404)

    def test_a_request_the_office_cancels_is_told_to_both_sides(self):
        self.assertEqual(self._post_end("supervisor", self.supervisor_appointment, self.office).status_code, 200)
        application = SupervisorApplication.objects.create(
            student=self.student, academic_semester=self.semester, proposed_supervisor=self.new_supervisor,
            research_title="Next", research_area="Area", research_abstract="Text", status=SupervisorApplication.Status.SUBMITTED_TO_SUPERVISOR,
        )
        lecturer = self.new_supervisor.lecturer
        lecturer.lifecycle_status = lecturer.Lifecycle.RETIRING
        lecturer.save(update_fields=["lifecycle_status"])
        cancel_pending_work(
            participant=lecturer, actor=self.office, record_type="SUPERVISOR_APPLICATION",
            record_id=application.pk, reason="Lecturer is retiring",
        )
        self.assertEqual(self.told("Supervisor request cancelled"), {
            self.student_user: "Your request to NEW-001 was cancelled.", self.new_supervisor: "The request from Lifecycle Student was cancelled.",
        })
        self.assertFalse(Notification.objects.filter(message__contains="retiring").exists())

    def test_research_changes_are_told(self):
        def ask():
            self.client.force_authenticate(self.student_user)
            response = self.client.post(
                "/api/appointments/research-amendments/", {"kind": "RESEARCH", "title": "Revised", "reason": "Changed scope"}, format="json",
            )
            self.assertEqual(response.status_code, 201, response.data)
            return response.data["id"]

        def decide(pk, **data):
            self.client.force_authenticate(self.supervisor)
            response = self.client.post(
                f"/api/appointments/research-amendments/{pk}/decision/", {"expectedStatus": "PENDING_SUPERVISOR", **data}, format="json",
            )
            self.assertEqual(response.status_code, 200, response.data)

        decide(ask(), decision="REJECT", reason="Too broad")
        self.assertEqual(set(self.told("Research change requires your review")), {self.supervisor})
        self.assertEqual(Notification.objects.get(title="Research change rejected").message, "Too broad")
        decide(ask(), decision="APPROVE")
        self.assertEqual(set(self.told("Research change approved")), {self.student_user})
        self.client.force_authenticate(self.student_user)
        waiting = self.client.post(
            "/api/appointments/research-amendments/", {"kind": "RESEARCH", "title": "Third", "reason": "Again"}, format="json",
        )
        self.assertEqual(waiting.status_code, 201, waiting.data)
        self._post_end("supervisor", self.supervisor_appointment, self.office)
        self.assertEqual(set(self.told("Research change cancelled")), {self.student_user, self.supervisor})

    def test_a_cancelled_research_change_does_not_repeat_the_status_reason(self):
        self.client.force_authenticate(self.student_user)
        request = {"kind": "RESEARCH", "title": "Revised", "reason": "Changed scope"}
        asked = self.client.post("/api/appointments/research-amendments/", request, format="json")
        self.assertEqual(asked.status_code, 201, asked.data)
        research_amendments.cancel_pending_amendments(
            self.student.pk, self.office, "Automatically cancelled on student withdrawn: Serious illness",
        )
        self.assertEqual(set(self.told("Research change cancelled")), {self.student_user, self.supervisor})
        self.assertFalse(Notification.objects.filter(message__contains="illness").exists())
        payload = research_amendments.request_payload(ResearchAmendment.objects.get(pk=asked.data["id"]), self.student_user)
        self.assertNotIn("illness", str(payload))
        payload = research_amendments.request_payload(ResearchAmendment.objects.get(pk=asked.data["id"]), self.office)
        self.assertIn("illness", str(payload))

    def test_an_approval_is_not_saved_without_its_notice(self):
        self._post_end("supervisor", self.supervisor_appointment, self.office)
        application = SupervisorApplication.objects.create(
            student=self.student, academic_semester=self.semester, proposed_supervisor=self.new_supervisor,
            research_title="Next", research_area="Area", research_abstract="Text", status=SupervisorApplication.Status.PENDING_COORDINATOR,
        )
        self.client.force_authenticate(self.coordinator)
        self.client.raise_request_exception = False
        url = f"/api/appointments/supervisor/applications/{application.pk}/coordinator-approve/"
        with patch.object(views, "notify_workflow", side_effect=RuntimeError("stopped")):
            self.assertEqual(self.client.post(url).status_code, 500)
        application.refresh_from_db()
        self.assertEqual(application.status, SupervisorApplication.Status.PENDING_COORDINATOR)
        self.assertEqual(self.client.post(url).status_code, 200)
        self.assertEqual(set(self.told("Supervisor appointment approved")), {self.student_user, self.new_supervisor})

    def test_a_former_supervisor_is_not_shown_as_the_current_one(self):
        office_record = f"appointments/panel/records/profile-{self.profile.pk}/"
        dossier = f"dashboard/progress/{self.student.matric_no}/"
        self.assertEqual(self.get(self.office, office_record)["supervisor"], "OLD-001")
        self.assertEqual(self.get(self.student_user, "appointments/panel/student/")["readinessState"], "READY_FOR_PANEL_RECOMMENDATION")
        self._post_end("supervisor", self.supervisor_appointment, self.office)
        self.assertEqual(self.get(self.office, office_record)["supervisor"], "Not assigned")
        self.assertEqual([row["supervisor"] for row in self.get(self.office, "appointments/panel/")], ["Not assigned"])
        self.assertEqual(self.get(self.office, dossier)["student"]["research"]["supervisor"], "Not assigned")
        self.assertEqual([row["supervisorName"] for row in self.get(self.office, "marks/assignment-options/")["students"]], ["Not assigned"])
        panel_page = self.get(self.student_user, "appointments/panel/student/")
        self.assertEqual((panel_page["readinessState"], panel_page["supervisorName"]), ("SUPERVISOR_REQUIRED", "Not assigned"))
        SupervisorApplication.objects.create(
            student=self.student, academic_semester=self.semester, proposed_supervisor=self.new_supervisor,
            research_title="Next", research_area="Area", research_abstract="Text", status=SupervisorApplication.Status.SUBMITTED_TO_SUPERVISOR,
        )
        panel_page = self.get(self.student_user, "appointments/panel/student/")
        self.assertEqual((panel_page["readinessState"], panel_page["supervisorName"]), ("SUPERVISOR_APPROVAL_PENDING", "NEW-001"))

    def test_active_panel_tracks_current_primary_and_keeps_original_nomination(self):
        panel = self._panel_appointment()
        self.assertEqual(self._post_end("supervisor", self.supervisor_appointment, self.office).status_code, 200)

        def check_primary(name, email):
            rows = self.get(self.office, "appointments/panel/")
            for key in (f"profile-{self.profile.pk}", f"appointment-{panel.pk}", f"recommendation-{panel.recommendation_id}"):
                rows.append(self.get(self.office, f"appointments/panel/records/{key}/"))
            for row in rows:
                self.assertEqual(row["supervisor"], name)
                self.assertEqual(row["supervisorEmail"], email)
                self.assertEqual(row["recommendation"]["supervisorName"], self.supervisor.full_name)
                self.assertEqual(row["appointmentLifecycle"]["status"], "ACTIVE")
            self.assertEqual(self.get(self.student_user, "appointments/panel/student/")["supervisorName"], name)

        check_primary("Not assigned", None)
        application = SupervisorApplication.objects.create(
            student=self.student, academic_semester=self.semester, proposed_supervisor=self.new_supervisor,
            research_title="Next", research_area="Area", research_abstract="Text", status=SupervisorApplication.Status.APPROVED,
        )
        SupervisorAppointment.objects.create(
            application=application, student=self.student, supervisor=self.new_supervisor, approved_by=self.coordinator,
        )
        check_primary(self.new_supervisor.full_name, self.new_supervisor.email)
        self.assertEqual(self._post_end("panel", panel, self.office).status_code, 200)
        self.assertEqual(self.get(self.office, "appointments/panel/")[0]["supervisor"], self.supervisor.full_name)

    def test_the_workload_shows_the_changed_topic(self):
        self.profile.proposed_topic = "Corrected topic"
        self.profile.save(update_fields=["proposed_topic"])
        rows = self.get(self.office, "appointments/supervisor/workload/")
        topics = [student["topic"] for row in rows for student in row["supervisees"]]
        self.assertEqual(topics, ["Corrected topic"])

    def test_a_second_nomination_sent_at_the_same_time_is_refused(self):
        self.client.force_authenticate(self.supervisor)
        checked = serializers.PanelRecommendationCreateSerializer.validate

        def another_first(serializer, attrs):
            attrs = checked(serializer, attrs)
            self.nominate(self.new_panel)
            return attrs

        with patch.object(serializers.PanelRecommendationCreateSerializer, "validate", another_first):
            response = self.client.post(
                "/api/appointments/panel/recommendations/",
                {"studentId": self.student.matric_no, "recommendedMemberId": "PANEL-001", "justification": "Expertise"}, format="json",
            )
        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("already exists", str(response.data))
        self.assertEqual(SupervisorAppointment.objects.filter(status="ACTIVE").count(), 1)
        self.assertEqual(PanelRecommendation.objects.count(), 1)
