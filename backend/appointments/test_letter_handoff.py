"""Check the appointment services and Letters callbacks across real commits."""
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from django.db import connections, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITransactionTestCase

from announcements.models import Notification
from letters import appointment_letters as letters
from letters.models import GeneratedLetter, LetterTemplate
from letters.test_appointment_letters import clear_sample_templates

from . import appointment_lifecycle, co_supervision, test_appointment_lifecycle as fixtures
from .models import CoSupervisorAppointment, CoSupervisorNomination


def separate_connection(operation, *args):
    try:
        return operation(*args)
    finally:
        connections.close_all()


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class LetterHandoffFixture(APITransactionTestCase):
    _lecturer = fixtures.AppointmentLifecycleTests._lecturer
    _panel_appointment = fixtures.AppointmentLifecycleTests._panel_appointment

    def setUp(self):
        self.enterContext(patch.object(letters, "email_users"))
        clear_sample_templates()
        fixtures.AppointmentLifecycleTests.setUp(self)
        supporting = CoSupervisorNomination.objects.create(
            student=self.student, primary_appointment=self.supervisor_appointment,
            nominator=self.supervisor, candidate=self.new_supervisor, academic_semester=self.semester,
            status="APPROVED", candidate_decided_at=timezone.now(), coordinator_decided_at=timezone.now(),
        )
        self.team = {
            letters.SUPPORTING: CoSupervisorAppointment.objects.create(
                nomination=supporting, student=self.student, supervisor=self.new_supervisor,
                approved_by=self.coordinator,
            ),
            letters.PANEL: self._panel_appointment(),
            letters.SUPERVISOR: self.supervisor_appointment,
        }
        for kind in self.team:
            LetterTemplate.objects.create(
                name=kind, purpose=letters.KINDS[kind][1], status=LetterTemplate.Status.ACTIVE,
                content="Appointment for {{STUDENT_NAME}}", letter_type="Academic Certification",
            )
        self.pool = self.enterContext(ThreadPoolExecutor(max_workers=1))

    def worker(self, operation, *args):
        return self.pool.submit(separate_connection, operation, *args).result(timeout=15)

    def end(self, appointment, outcome="WITHDRAWN"):
        options = dict(appointment_id=appointment.pk, actor=self.office,
                       outcome=outcome, reason="Office decision")
        if isinstance(appointment, CoSupervisorAppointment):
            return co_supervision.end_appointment(**options)
        return appointment_lifecycle.end_appointment(model=type(appointment), **options)


class AppointmentLetterHandoffTests(LetterHandoffFixture):
    def test_issuance_then_withdrawal_revokes_only_after_commit(self):
        for kind, appointment in self.team.items():
            with self.subTest(kind=kind):
                self.worker(letters.make_letter_after_approval, type(appointment), appointment.pk)
                letter = GeneratedLetter.objects.get(**{letters.KINDS[kind][2]: appointment})
                self.assertEqual(letter.status, "Issued")
                with transaction.atomic():
                    self.end(appointment)
                    letter.refresh_from_db()
                    self.assertEqual(letter.status, "Issued")
                letter.refresh_from_db()
                self.assertEqual(letter.status, "Revoked")
                self.assertEqual(letter.revoked_by_id, self.office.pk)
                self.assertTrue(Notification.objects.filter(
                    event_key=f"letters:letter-revoked:{letter.pk}", recipient=self.student_user,
                ).exists())
        self.assertFalse(GeneratedLetter.objects.filter(status__in=letters.LIVE).exists())

    def test_late_approval_callback_and_manual_retry_after_withdrawal(self):
        for kind, appointment in self.team.items():
            with self.subTest(kind=kind):
                self.end(appointment)
                self.worker(letters.make_letter_after_approval, type(appointment), appointment.pk)
                result = self.worker(letters.create_letters, [(kind, appointment.pk)], self.office)
                self.assertIsNone(result[0]["letterId"])
                self.assertFalse(GeneratedLetter.objects.exists())
                self.assertFalse(Notification.objects.filter(event_key__startswith="letters:appointment-letter:").exists())

    def test_normal_completion_retains_issued_letters(self):
        for kind, appointment in self.team.items():
            with self.subTest(kind=kind):
                result = self.worker(letters.create_letters, [(kind, appointment.pk)], self.office)
                self.end(appointment, "COMPLETED")
                letter = GeneratedLetter.objects.get(pk=result[0]["letterId"])
                self.assertEqual(letter.status, "Issued")
                self.assertIsNone(letter.revoked_at)

    def test_rollback_preserves_the_appointment_and_issued_letter(self):
        self.worker(letters.make_letter_after_approval, type(self.supervisor_appointment), self.supervisor_appointment.pk)
        with transaction.atomic():
            self.end(self.supervisor_appointment)
            transaction.set_rollback(True)
        self.supervisor_appointment.refresh_from_db()
        self.assertEqual(self.supervisor_appointment.status, "ACTIVE")
        self.assertEqual(GeneratedLetter.objects.get().status, "Issued")
        self.assertFalse(Notification.objects.filter(event_key__startswith="letters:letter-revoked:").exists())
