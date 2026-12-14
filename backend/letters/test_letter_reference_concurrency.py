from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import sleep
from unittest import mock

from django.db import close_old_connections, connection, connections, transaction
from django.utils import timezone
from rest_framework.test import APIClient, APITransactionTestCase

from . import request_views
from .models import GeneratedLetter, LetterReferenceCounter, LetterTemplate
from .references import next_reference_number
from .test_letter_requests import REQUESTS, User, make_student, make_user


class ReferenceNumberConcurrencyTests(APITransactionTestCase):
    def parallel(self, functions):
        barrier = Barrier(len(functions))

        def worker(function):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SET statement_timeout = '20s'")
                barrier.wait(timeout=10)
                return function()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(functions)) as pool:
            futures = [pool.submit(worker, function) for function in functions]
            return [future.result(timeout=30) for future in futures]

    def test_parallel_requests_never_share_a_number_even_for_a_new_prefix(self):
        def take():
            with transaction.atomic():
                return next_reference_number("UMF/PG/RACE", 2026)

        numbers = self.parallel([take] * 4)

        self.assertCountEqual(numbers, [f"UMF/PG/RACE/2026/{n:04d}" for n in range(1, 5)])
        self.assertEqual(
            LetterReferenceCounter.objects.get(prefix="UMF/PG/RACE", year=2026).last_number, 4
        )

    def test_requests_approved_at_the_same_time_get_different_numbers(self):
        template = LetterTemplate.objects.create(
            name="Confirmation of Study",
            status=LetterTemplate.Status.ACTIVE,
            reference_prefix="UMF/PG/ENR",
            content="Dear {{STUDENT_NAME}}, ref {{REFERENCE_NUMBER}}",
        )
        office = make_user("office.race@example.test", User.Role.OFFICE_ADMIN)
        ids = []
        for index in range(3):
            client = APIClient()
            client.force_authenticate(make_student(f"RACE00{index}"))
            ids.append(client.post(REQUESTS, {"templateId": template.pk}, format="json").data["id"])

        def approve(request_id):
            def call():
                client = APIClient()
                client.force_authenticate(office)
                response = client.post(f"{REQUESTS}{request_id}/approve/", {"values": {}}, format="json")
                return response.status_code, response.data.get("referenceNumber")

            return call

        results = self.parallel([approve(request_id) for request_id in ids])

        year = timezone.localdate().year
        self.assertEqual([code for code, _ in results], [200, 200, 200])
        self.assertCountEqual(
            [reference for _, reference in results],
            [f"UMF/PG/ENR/{year}/{n:04d}" for n in range(1, 4)],
        )

    def test_a_double_click_queues_one_request(self):
        template = LetterTemplate.objects.create(
            name="Visa Letter", status=LetterTemplate.Status.ACTIVE, content="For {{STUDENT_NAME}}"
        )
        student = make_student("RACE100")

        def ask():
            client = APIClient()
            client.force_authenticate(student)
            return client.post(REQUESTS, {"templateId": template.pk}, format="json").status_code

        codes = self.parallel([ask, ask, ask])

        self.assertEqual(sorted(codes), [201, 409, 409])
        self.assertEqual(GeneratedLetter.objects.filter(status=GeneratedLetter.Status.PENDING).count(), 1)

    def test_a_letter_type_is_not_deleted_while_a_student_asks_for_it(self):
        template = LetterTemplate.objects.create(
            name="Visa Letter", status=LetterTemplate.Status.ACTIVE, content="For {{STUDENT_NAME}}"
        )
        student = make_student("RACE200")
        office = make_user("office.race@example.test", User.Role.OFFICE_ADMIN)
        asking = Event()
        allowed = request_views.template_refusal

        def slowly(*args):
            asking.set()
            sleep(0.5)
            return allowed(*args)

        def ask():
            client = APIClient()
            client.force_authenticate(student)
            return client.post(REQUESTS, {"templateId": template.pk}, format="json").status_code

        def delete():
            client = APIClient()
            client.force_authenticate(office)
            asking.wait(timeout=10)
            return client.delete(f"/api/letter-templates/{template.pk}/").status_code

        with mock.patch.object(request_views, "template_refusal", slowly):
            self.assertEqual(self.parallel([ask, delete]), [201, 409])
