"""A letter the database refuses is never reported as already requested or already made."""
from django.db import connection

from .models import GeneratedLetter
from .test_appointment_letters import CREATE, AppointmentLetterFixtures
from .test_letter_requests import LetterRequestTestCase, make_student


def refuse_every_letter():
    with connection.cursor() as cursor:
        cursor.execute("SET CONSTRAINTS ALL IMMEDIATE")
        cursor.execute("ALTER TABLE letters_generatedletter ADD CONSTRAINT refused CHECK (id < 0) NOT VALID")


class RequestErrorTests(LetterRequestTestCase):
    def test_a_refused_request_is_not_called_a_second_one(self):
        student = make_student("ERR001")
        refuse_every_letter()
        self.client.raise_request_exception = False
        self.assertEqual(self.ask(student).status_code, 500)
        self.assertFalse(GeneratedLetter.objects.exists())

    def test_asking_twice_is_still_refused(self):
        student = make_student("ERR002")
        self.assertEqual(self.ask(student).status_code, 201)
        self.assertEqual(self.ask(student).data["code"], "letter_request_pending")


class AppointmentLetterErrorTests(AppointmentLetterFixtures):
    def test_the_office_is_told_which_letters_were_not_made(self):
        appointments = [self.appoint_supervisor(student, self.supervisor) for student in (self.ali, self.bella)]
        self.make_template()
        refuse_every_letter()
        self.as_user(self.office)
        with self.assertLogs("letters.appointment_letters", "ERROR"):
            response = self.client.post(
                CREATE, {"appointments": [{"kind": "supervisor", "id": row.pk} for row in appointments]}, format="json",
            )
        self.assertEqual((response.status_code, response.data["made"]), (200, 0))
        self.assertEqual([row["problem"] for row in response.data["results"]], ["Something went wrong while making it."] * 2)
