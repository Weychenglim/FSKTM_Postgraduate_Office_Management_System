import threading
import time
from smtplib import SMTPAuthenticationError, SMTPRecipientsRefused
from types import SimpleNamespace
from unittest import mock

from django.core import mail
from django.test import SimpleTestCase, override_settings

from announcements.emails import NOTICE, SMTP_BACKEND, email_users


def person(pk, email, email_on=True):
    return SimpleNamespace(pk=pk, is_active=True, email=email, email_notifications=email_on)


ALI = person(1, "ali@example.test")
BAD = person(2, "bad@example.test")
SITI = person(3, "siti@example.test")
OFF = person(4, "off@example.test", email_on=False)


class FakeServer:
    """A mail connection that refuses bad@example.test, or everyone when it is down."""

    def __init__(self, down=False):
        self.down, self.opened, self.sent = down, 0, []

    def open(self):
        self.opened += 1
        if self.down:
            raise SMTPAuthenticationError(535, b"Username and Password not accepted")

    def close(self):
        pass

    def send_messages(self, messages):
        for message in messages:
            if message.to == [BAD.email]:
                raise SMTPRecipientsRefused({BAD.email: (550, b"No such user")})
            self.sent += message.to
        return len(messages)


class BackgroundEmailTests(SimpleTestCase):
    @override_settings(EMAIL_BACKEND=SMTP_BACKEND)
    def test_a_page_hands_real_mail_to_a_background_send(self):
        with mock.patch("announcements.emails.background") as background, \
                mock.patch("announcements.emails.get_connection") as connection:
            self.assertEqual(email_users([ALI, OFF], NOTICE, "Your letter", "Ready.", wait=False), 1)
        connection.assert_not_called()
        background.submit.assert_called_once()
        self.assertEqual(background.submit.call_args.args[1:], ([ALI], "Your letter", "Ready."))

    @override_settings(EMAIL_BACKEND=SMTP_BACKEND)
    def test_a_command_cannot_exit_before_its_background_mail_is_sent(self):
        senders = []
        with mock.patch("announcements.emails._send", side_effect=lambda *_: senders.append(threading.current_thread())):
            email_users([ALI], NOTICE, "Your letter", "Ready.", wait=False)
            deadline = time.monotonic() + 5
            while not senders and time.monotonic() < deadline:
                time.sleep(0.01)
        self.assertIsNot(senders[0], threading.current_thread())
        self.assertFalse(senders[0].daemon)

    @override_settings(EMAIL_BACKEND=SMTP_BACKEND)
    def test_many_notices_at_once_share_a_few_connections(self):
        lock, now, most, sent = threading.Lock(), [0], [0], []

        def send(users, *_):
            with lock:
                now[0] += 1
                most[0] = max(most[0], now[0])
            time.sleep(0.02)
            with lock:
                now[0] -= 1
                sent.extend(users)

        with mock.patch("announcements.emails._send", side_effect=send):
            for _ in range(20):
                email_users([ALI], NOTICE, "Your letter", "Ready.", wait=False)
            deadline = time.monotonic() + 10
            while len(sent) < 20 and time.monotonic() < deadline:
                time.sleep(0.01)
        self.assertEqual(len(sent), 20)
        self.assertLessEqual(most[0], 3)

    @override_settings(EMAIL_BACKEND=SMTP_BACKEND)
    def test_scheduled_commands_still_wait_for_the_count(self):
        server = FakeServer()
        with mock.patch("announcements.emails.background") as background, \
                mock.patch("announcements.emails.get_connection", return_value=server):
            self.assertEqual(email_users([ALI], NOTICE, "Your letter", "Ready."), 1)
        background.submit.assert_not_called()
        self.assertEqual(server.sent, [ALI.email])

    def test_other_backends_send_straight_away(self):
        with mock.patch("announcements.emails.background") as background:
            self.assertEqual(email_users([ALI], NOTICE, "Your letter", "Ready.", wait=False), 1)
        background.submit.assert_not_called()
        self.assertEqual(mail.outbox[0].to, ["ali@example.test"])


class FailedEmailTests(SimpleTestCase):
    def send(self, server):
        with mock.patch("announcements.emails.get_connection", return_value=server), \
                self.assertLogs("announcements.emails", "ERROR") as logs:
            return email_users([ALI, BAD, SITI], NOTICE, "Your letter", "Ready."), logs.records

    def test_one_refused_address_is_logged_and_the_others_still_get_theirs(self):
        server = FakeServer()
        sent, records = self.send(server)
        self.assertEqual((sent, server.sent), (2, [ALI.email, SITI.email]))
        self.assertEqual([record.getMessage() for record in records], ["User 2 was not emailed: Your letter"])

    def test_a_server_that_cannot_be_reached_is_tried_once_and_logged(self):
        server = FakeServer(down=True)
        sent, records = self.send(server)
        self.assertEqual((sent, server.opened), (0, 1))
        self.assertIn("3 email(s) were not sent", records[0].getMessage())
