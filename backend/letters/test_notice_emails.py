"""Every letter notification is emailed too, when the person's email alerts are on."""
from django.contrib.auth import get_user_model
from django.core import mail

from announcements.models import Notification

from .test_letter_requests import REQUESTS, LetterRequestTestCase, make_student, make_user

User = get_user_model()


class LetterNoticeEmailTests(LetterRequestTestCase):
    def sent(self):
        return [(message.to[0], message.subject) for message in mail.outbox]

    def test_the_office_is_emailed_about_a_new_request(self):
        quiet = make_user("office.quiet@example.test", User.Role.OFFICE_ADMIN)
        User.objects.filter(pk=quiet.pk).update(email_notifications=False)
        with self.captureOnCommitCallbacks(execute=True):
            request_id = self.ask(make_student("LTR100"), note="For my bank").data["id"]
        self.assertEqual(self.sent(), [(self.office.email, "Letter request: Visa Support Letter")])
        self.assertIn("Student LTR100 (LTR100) asked for a Visa Support Letter.", mail.outbox[0].body)
        self.assertIn("For my bank", mail.outbox[0].body)
        self.assertIn(f"/letters/requests/{request_id}", mail.outbox[0].body)
        self.assertEqual(Notification.objects.filter(recipient=quiet).count(), 1)

    def resend(self, student):
        letter_id = self.issue(student).data["id"]
        mail.outbox.clear()
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"{REQUESTS}{letter_id}/resend-notification/")
        self.assertEqual(response.status_code, 200)

    def test_sending_the_notification_again_emails_the_student_again(self):
        student = make_student("LTR101", email_alerts=True)
        self.resend(student)
        self.assertEqual(self.sent(), [(student.email, "Letter approved: Visa Support Letter")])
        self.assertIn(f"UMF/PG/VISA/{self.year}/0001", mail.outbox[0].body)

    def test_sending_it_again_sends_no_email_when_alerts_are_off(self):
        student = make_student("LTR102")
        self.resend(student)
        self.assertEqual(self.sent(), [])
        self.assertEqual(Notification.objects.filter(recipient=student).count(), 2)
