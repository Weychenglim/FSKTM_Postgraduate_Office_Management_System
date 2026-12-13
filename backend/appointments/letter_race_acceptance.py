"""Joint H06 check. Run with python manage.py test appointments.letter_race_acceptance."""
from unittest.mock import patch

from django.db import transaction
from rest_framework.test import APIClient

from announcements.models import Notification
from letters import appointment_letters as letters
from letters.models import GeneratedLetter, LetterTemplate

from .test_letter_handoff import LetterHandoffFixture


class LetterRaceAcceptance(LetterHandoffFixture):
    def check_creation(self, *, manual):
        create = letters.create_appointment_letter

        def withdraw_after_read(appointment, **kwargs):
            self.assertEqual(appointment.status, "ACTIVE")
            self.worker(self.end, appointment)
            return create(appointment, **kwargs)

        for kind, appointment in self.team.items():
            with self.subTest(kind=kind):
                before = self.issue_notices()
                # Pause between the initial active lookup and the shared creation service.
                with patch.object(letters, "create_appointment_letter", withdraw_after_read):
                    if manual:
                        letters.create_letters([(kind, appointment.pk)], self.office)
                    else:
                        letters.make_letter_after_approval(type(appointment), appointment.pk)
                appointment.refresh_from_db()
                self.assertEqual(appointment.status, "ENDED")
                records = GeneratedLetter.objects.filter(**{letters.KINDS[kind][2]: appointment})
                self.assertEqual((records.count(), self.issue_notices() - before), (0, 0))

    def test_automatic_creation(self):
        self.check_creation(manual=False)

    def test_manual_creation(self):
        self.check_creation(manual=True)

    def issue_notices(self):
        return Notification.objects.filter(event_key__startswith="letters:appointment-letter:").count()

    def issue_before_revocation(self, appointment, letter):
        self.assertEqual(type(appointment).objects.get(pk=appointment.pk).status, "ENDED")
        if letter.status == "Pending":
            client = APIClient()
            client.force_authenticate(self.office)
            response = client.post(f"/api/letters/requests/{letter.pk}/approve/",
                                   {"values": {"ATTENDANCE": "92%"}}, format="json")
            return response.status_code
        try:
            letters.reissue_letter(letter.pk, self.office)
        except letters.LetterRefused:
            return 409
        return 200

    def check_existing(self, initial_status, final_status):
        for kind, appointment in self.team.items():
            with self.subTest(kind=kind):
                letter, problem = letters.create_appointment_letter(appointment)
                self.assertIsNone(problem)
                self.assertEqual(letter.status, initial_status)
                before = self.issue_notices()
                responses = []
                with transaction.atomic():
                    # The withdrawal is visible to the other connection before the
                    # post-save revocation callback registered by end() runs.
                    transaction.on_commit(lambda: responses.append(
                        self.worker(self.issue_before_revocation, appointment, letter)))
                    self.end(appointment)
                letter.refresh_from_db()
                self.assertEqual(
                    (responses, self.issue_notices() - before, letter.status, letter.replaced_by_id),
                    ([409], 0, final_status, None),
                )

    def test_reissue(self):
        self.check_existing("Issued", "Revoked")

    def test_pending_approval(self):
        LetterTemplate.objects.filter(status=LetterTemplate.Status.ACTIVE).update(
            content="Attendance: {{ATTENDANCE}}",
            custom_fields=[{"name": "ATTENDANCE", "label": "Attendance (%)", "hint": ""}],
        )
        self.check_existing("Pending", "Withdrawn")
