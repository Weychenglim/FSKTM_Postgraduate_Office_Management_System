"""A letter stops counting when its appointment ends, even when the notice about it can't be sent."""
import logging
from unittest import mock

from django.core import mail
from django.db import DatabaseError
from django.db.models import QuerySet

from announcements.models import Notification

from .models import GeneratedLetter
from .test_appointment_letter_lifecycle import LifecycleFixtures

UNFINISHED = "/api/letters/appointment-letters/unfinished/"
Status = GeneratedLetter.Status


class RevocationNoticeTests(LifecycleFixtures):
    def setUp(self):
        super().setUp()
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        self.primary = self.appoint_supervisor(self.ali, self.supervisor)

    def letter(self, **link):
        return GeneratedLetter.objects.get(**link)

    def no_notices(self, people=None):
        from .notices import send_notice

        def send(recipient, **fields):
            if people is None or recipient in people:
                raise RuntimeError("Notices are down.")
            return send_notice(recipient, **fields)

        return mock.patch("letters.appointment_letters.send_notice", side_effect=send)

    def unfinished(self):
        self.as_user(self.office)
        return [(row["letterId"], row["problem"]) for row in self.client.get(UNFINISHED).data]

    def finish(self):
        self.as_user(self.office)
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post(UNFINISHED).data

    def test_every_kind_of_letter_is_revoked_and_the_notice_can_be_sent_later(self):
        supporting = self.appoint_supporting(self.ali, self.primary, self.helper)
        panel = self.appoint_panel(self.bella, self.panel)
        ended = (
            (supporting, self.letter(co_supervisor_appointment=supporting)),
            (panel, self.letter(panel_appointment=panel)),
            (self.primary, self.letter(supervisor_appointment=self.primary)),
        )
        for appointment, letter in ended:
            with self.subTest(kind=letter.purpose):
                with self.no_notices():
                    self.end(appointment, "OTHER")
                letter.refresh_from_db()
                self.assertEqual((letter.status, letter.revoke_notice_due), (Status.REVOKED, True))
                self.assertEqual(self.unfinished(), [(str(letter.pk), "Notice not sent")])
                people = letter.recipients.count()
                self.assertEqual(self.finish(), {"finished": 1, "left": []})
                self.assertEqual(self.revoke_notices(letter).count(), people)
                self.finish()
                self.assertEqual(self.revoke_notices(letter).count(), people)

    def test_only_the_person_who_was_missed_is_told_again(self):
        letter = self.letter(supervisor_appointment=self.primary)
        with self.no_notices([self.supervisor]):
            self.end(self.primary, "OTHER")
        self.assertEqual([notice.recipient for notice in self.revoke_notices(letter)], [self.ali.user])
        self.finish()
        self.assertEqual({notice.recipient for notice in self.revoke_notices(letter)}, {self.ali.user, self.supervisor})
        self.assertEqual(self.revoke_notices(letter).count(), 2)

    def test_everyone_on_the_letter_is_emailed_once(self):
        letter = self.letter(supervisor_appointment=self.primary)
        mail.outbox.clear()
        with self.no_notices([self.supervisor]):
            self.end(self.primary, "OTHER")
        self.assertEqual([message.to for message in mail.outbox], [[self.ali.user.email]])
        self.assertIn("no longer valid", mail.outbox[0].body)
        self.assertIn("/letters/my-letters", mail.outbox[0].body)
        self.finish()
        self.finish()
        self.assertEqual([message.to for message in mail.outbox], [[self.ali.user.email], [self.supervisor.email]])
        self.assertIn(f"/files/letters/{letter.pk}", mail.outbox[1].body)

    def test_a_revoke_that_cannot_clear_its_mark_is_still_saved(self):
        letter = self.letter(supervisor_appointment=self.primary)
        self.as_user(self.office)
        update = QuerySet.update

        def broken(rows, **fields):
            if "revoke_notice_due" in fields:
                raise DatabaseError("stopped")
            return update(rows, **fields)

        with mock.patch.object(QuerySet, "update", broken):
            response = self.client.post(f"/api/letters/requests/{letter.pk}/revoke/", {"reason": "Wrong title"}, format="json")
        self.assertEqual((response.status_code, response.data["revokeNoticeDue"]), (200, True))
        self.assertEqual(self.revoke_notices(letter).count(), 2)
        self.assertEqual(self.finish(), {"finished": 1, "left": []})
        self.assertEqual(self.revoke_notices(letter).count(), 2)

    def test_a_letter_left_behind_is_listed_and_revoked(self):
        letter = self.letter(supervisor_appointment=self.primary)
        with mock.patch("letters.appointment_letters._end_reason", side_effect=RuntimeError("stopped")):
            self.end(self.primary, "OTHER")
        letter.refresh_from_db()
        self.assertEqual(letter.status, Status.ISSUED)
        self.assertEqual(self.unfinished(), [(str(letter.pk), "Still issued")])
        self.assertEqual(self.finish()["left"], [])
        letter.refresh_from_db()
        self.assertEqual((letter.status, letter.revoke_notice_due), (Status.REVOKED, False))
        self.assertEqual(self.revoke_notices(letter).count(), 2)

    def test_the_letter_of_a_completed_appointment_is_not_listed(self):
        self.end(self.primary, "COMPLETED")
        self.assertEqual(self.letter(supervisor_appointment=self.primary).status, Status.ISSUED)
        self.assertEqual(self.unfinished(), [])

    def test_the_office_revoke_is_saved_and_says_the_notice_is_due(self):
        letter = self.letter(supervisor_appointment=self.primary)
        self.as_user(self.office)
        with self.no_notices():
            response = self.client.post(f"/api/letters/requests/{letter.pk}/revoke/", {"reason": "Wrong title"}, format="json")
        self.assertEqual((response.status_code, response.data["status"], response.data["revokeNoticeDue"]), (200, "Revoked", True))
        self.assertFalse(Notification.objects.filter(title__startswith="Letter revoked").exists())
        self.assertEqual(self.finish(), {"finished": 1, "left": []})

    def test_only_the_office_can_see_or_finish_them(self):
        for user in (self.supervisor, self.coordinator, self.ali.user):
            self.as_user(user)
            self.assertEqual(self.client.get(UNFINISHED).status_code, 403)
            self.assertEqual(self.client.post(UNFINISHED).status_code, 403)
