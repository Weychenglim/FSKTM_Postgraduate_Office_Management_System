"""Appointment notifications are emailed too, when the person's email alerts are on."""
from django.contrib.auth import get_user_model
from django.core import mail
from django.test import override_settings
from rest_framework.test import APITestCase

from accounts.participant_lifecycle import transition_student
from announcements.models import Notification

from . import test_appointment_lifecycle as fixture
from .models import SupervisorApplication
from .notifications import publish_workflow_notification

User = get_user_model()


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class AppointmentNoticeEmailTests(APITestCase):
    setUp = fixture.AppointmentLifecycleTests.setUp
    _lecturer = fixture.AppointmentLifecycleTests._lecturer
    _post_end = fixture.AppointmentLifecycleTests._post_end

    def sent(self):
        return sorted((message.to[0], message.subject) for message in mail.outbox)

    def body_for(self, user):
        return next(message.body for message in mail.outbox if message.to == [user.email])

    def publish(self, **values):
        notice = {
            "recipient": self.supervisor, "actor": self.office, "event_key": "supervisor:7:test", "title": "Supervisor request cancelled",
            "summary": "Lifecycle Student cancelled their supervisor request.", "message": "Changed topic",
            "module_label": "Supervisor Appointment", "target_module": "SUPERVISOR_APPOINTMENTS",
            "record_type": "SUPERVISOR_APPLICATION", "record_id": 7, **values,
        }
        with self.captureOnCommitCallbacks(execute=True):
            return publish_workflow_notification(**notice)

    def test_a_new_notification_is_emailed_once(self):
        self.publish()
        self.publish()
        self.assertEqual(self.sent(), [(self.supervisor.email, "Supervisor request cancelled")])
        self.assertTrue(mail.outbox[0].body.startswith("Lifecycle Student cancelled their supervisor request.\n\nChanged topic\n\n"))

    def test_the_same_words_are_not_repeated(self):
        expired = "The semester closed before this request was decided."
        self.publish(recipient=None, recipient_id=self.supervisor.pk, summary=expired, message=expired)
        self.assertEqual(self.sent(), [(self.supervisor.email, "Supervisor request cancelled")])
        self.assertEqual(mail.outbox[0].body.count(expired), 1)

    def test_no_email_when_alerts_are_off(self):
        User.objects.filter(pk=self.supervisor.pk).update(email_notifications=False)
        self.assertIsNotNone(self.publish())
        self.assertEqual(self.sent(), [])

    def test_the_email_opens_the_same_page_as_the_notification(self):
        for module, record, page in (
            ("SUPERVISOR_APPOINTMENTS", "SUPERVISOR_APPLICATION", "/supervisor-appointments/7"),
            ("SUPERVISOR_APPOINTMENTS", "SUPERVISOR_APPOINTMENT", "/supervisor-appointments/ended/7"),
            ("SUPERVISOR_APPOINTMENTS", "RESEARCH_AMENDMENT", "/supervisor-appointments/research-changes/7"),
            ("SUPERVISOR_APPOINTMENTS", "CO_SUPERVISOR_NOMINATION", "/supervisor-appointments"),
            ("PANEL_APPOINTMENTS", "PANEL_RECOMMENDATION", "/panel-appointments/recommendations/7"),
            ("PANEL_APPOINTMENTS", "PANEL_APPOINTMENT", "/panel-appointments/ended/7"),
        ):
            with self.subTest(record=record):
                mail.outbox.clear()
                self.publish(event_key=f"test:{record}", target_module=module, record_type=record)
                self.assertRegex(mail.outbox[0].body, rf"Open it in the portal: \S+[^/]{page}\n")

    def test_a_cancelled_research_change_opens_supervisor_appointments(self):
        for action in ("cancel", "system_cancel"):
            mail.outbox.clear()
            self.publish(event_key=f"research-change:7:{action}", record_type="RESEARCH_AMENDMENT")
            self.assertRegex(mail.outbox[0].body, r"Open it in the portal: \S+[^/]/supervisor-appointments\n")

    def test_ending_an_appointment_emails_both_sides(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self._post_end("supervisor", self.supervisor_appointment, self.office)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.sent(), [
            (self.student_user.email, "Supervisor appointment ended"), (self.supervisor.email, "Supervisor appointment ended"),
        ])
        self.assertIn("OLD-001's supervisor appointment has ended.", self.body_for(self.student_user))
        self.assertIn("Lifecycle Student: Withdrawn.", self.body_for(self.supervisor))

    def test_an_account_closed_in_the_same_step_gets_no_email(self):
        SupervisorApplication.objects.filter(pk=self.application.pk).update(status=SupervisorApplication.Status.SUBMITTED_TO_SUPERVISOR)
        with self.captureOnCommitCallbacks(execute=True):
            transition_student(matric_no=self.student.matric_no, actor=self.office, target_status="DECEASED", reason="Told by the family")
        self.assertTrue(Notification.objects.filter(recipient=self.student_user).exists())
        self.assertEqual({address for address, _ in self.sent()}, {self.supervisor.email})
