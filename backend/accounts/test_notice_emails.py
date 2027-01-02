"""Registry notifications are emailed too, when the person's email alerts are on."""
from django.core import mail

from accounts.models import Coordinator, Lecturer, User
from accounts.test_project_stage_rules import S1_26, S2_26, STAGES, StageBase
from accounts.test_registry_semesters import DS
from announcements.models import Notification


class RegistryNoticeEmailTests(StageBase):
    def sent(self):
        return [(message.to[0], message.subject) for message in mail.outbox]

    def leave(self, student):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"/api/registry/students/{student.matric_no}/status-action/",
                {"action": "LEAVE", "reason": "Dean approved", "outcome": "LEAVE"}, format="json",
            )
        self.assertEqual(response.status_code, 200, response.data)

    def test_a_status_change_is_emailed_to_the_student(self):
        student = self.student("NE1", S1_26, S2_26, intake="2026/2027 Semester I")
        self.leave(student)
        self.assertEqual(self.sent(), [(student.user.email, "You are on semester leave")])
        self.assertIn("Reason: Dean approved", mail.outbox[0].body)
        self.assertIn("/dashboard", mail.outbox[0].body)

    def test_no_status_email_when_alerts_are_off(self):
        student = self.student("NE2", S1_26, S2_26, intake="2026/2027 Semester I")
        User.objects.filter(pk=student.user_id).update(email_notifications=False)
        self.leave(student)
        self.assertEqual(self.sent(), [])
        self.assertEqual(Notification.objects.get(recipient=student.user).title, "You are on semester leave")

    def test_a_correction_request_and_its_answer_are_emailed(self):
        coordinator = User.objects.create_user(email="ds.coord@example.test", password="pw", full_name="DS Coordinator", role=User.Role.COORDINATOR)
        Coordinator.objects.create(lecturer=Lecturer.objects.create(user=coordinator, staff_no="NE-C1"), programme_managed=DS)
        student = self.student("NE3", S1_26, S2_26, intake="2026/2027 Semester I")
        self.said(student, self.portal, "NONE")

        self.client.force_authenticate(student.user)
        with self.captureOnCommitCallbacks(execute=True):
            asked = self.client.post(f"{STAGES}mine/correction/", {"note": "I registered late"}, format="json")
        self.assertEqual(asked.status_code, 200, asked.data)
        self.assertEqual(self.sent(), [(coordinator.email, "Research Project registration: correction requested")])
        self.assertIn("/registry/project-stages", mail.outbox[0].body)

        mail.outbox.clear()
        self.client.force_authenticate(coordinator)
        with self.captureOnCommitCallbacks(execute=True):
            kept = self.client.post(f"{STAGES}keep/", {"semesterId": self.portal.pk, "students": [student.matric_no]}, format="json")
        self.assertEqual(kept.status_code, 200, kept.data)
        self.assertEqual(self.sent(), [(student.user.email, "Research Project registration checked")])
