"""NRIC, passport number and address in the Student Registry."""

import io
import json

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook
from rest_framework import status
from rest_framework.test import APITestCase

from appointments.section_a import student_particulars

from .models import Coordinator, Lecturer, RegistryImportBatch, Student, StudentRegistry, User
from .programmes import APPROVED_PROGRAMMES
from .registry_import import IMPORT_HEADERS

DS = APPROVED_PROGRAMMES[0]
STUDENTS = "/api/registry/students/"
IMPORT = "/api/registry/students/import/"
INSPECT = "/api/registry/students/import/inspect/"
PRIVATE = ("identityType", "identityNumber", "address")


class IdentityTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        self.office = self.user("identity-office@example.test", User.Role.OFFICE_ADMIN)
        self.student = Student.objects.create(
            user=self.user("identity-student@example.test", User.Role.STUDENT), matric_no="WQD410001", programme=DS
        )
        self.url = f"{STUDENTS}{self.student.matric_no}/"
        self.client.force_authenticate(self.office)

    def user(self, email, role):
        return User.objects.create_user(email=email, password="pw-identity-8101", full_name=email.split("@")[0], role=role)

    def saved(self, matric="WQD410001"):
        row = StudentRegistry.objects.get(student__matric_no=matric)
        return row.ic_number, row.passport_number, row.address


class RegistryIdentityTests(IdentityTestCase):
    def test_the_office_records_switches_and_clears_identity(self):
        response = self.client.patch(self.url, {"identityType": "NRIC", "identityNumber": "990101 14 5678", "address": "1 Jalan A\nKL"})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual([response.data[key] for key in PRIVATE], ["NRIC", "990101-14-5678", "1 Jalan A\nKL"])
        self.assertEqual(self.saved(), ("990101-14-5678", "", "1 Jalan A\nKL"))

        response = self.client.patch(self.url, {"identityType": "PASSPORT", "identityNumber": "a1234567"})
        self.assertEqual(response.data["identityNumber"], "A1234567")
        self.assertEqual(self.saved(), ("", "A1234567", "1 Jalan A\nKL"))
        particulars = student_particulars(self.student, None)
        self.assertEqual((particulars["identityType"], particulars["identityNumber"]), ("PASSPORT", "A1234567"))

        self.client.patch(self.url, {"phone": "0123456789"})
        self.assertEqual(self.saved(), ("", "A1234567", "1 Jalan A\nKL"))
        self.client.patch(self.url, {"identityType": "", "identityNumber": "", "address": ""})
        self.assertEqual(self.saved(), ("", "", ""))

    def test_a_bad_number_saves_nothing_else_on_the_form(self):
        response = self.client.patch(self.url, {"phone": "0190000000", "identityType": "NRIC", "identityNumber": "99010114567"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("identityNumber", response.data)
        self.student.user.refresh_from_db()
        self.assertEqual(self.student.user.phone, "")

    def test_only_the_office_sees_or_changes_identity_and_address(self):
        StudentRegistry.objects.create(student=self.student, ic_number="990101-14-5678", address="1 Jalan A")
        response = self.client.get(self.url)
        self.assertEqual(response.data["identityNumber"], "990101-14-5678")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertNotIn("990101-14-5678", str(self.client.get(STUDENTS).data))

        lecturer = self.user("identity-lecturer@example.test", User.Role.LECTURER)
        Lecturer.objects.create(user=lecturer, staff_no="ID-LECT-1", programme=DS)
        coordinator = self.user("identity-coordinator@example.test", User.Role.COORDINATOR)
        profile = Lecturer.objects.create(user=coordinator, staff_no="ID-COORD-1")
        Coordinator.objects.create(lecturer=profile, programme_managed=DS)
        for reader in (lecturer, coordinator):
            self.client.force_authenticate(reader)
            response = self.client.get(self.url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            for key in PRIVATE:
                self.assertNotIn(key, response.data)
            refused = self.client.patch(self.url, {"address": "Elsewhere"})
            self.assertEqual(refused.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.saved(), ("990101-14-5678", "", "1 Jalan A"))

    def test_registering_a_student_with_and_without_the_details(self):
        base = {"programme": DS, "sendInvite": False}
        given = {"identityType": "PASSPORT", "identityNumber": "p7654321", "address": "2 Jalan B"}
        response = self.client.post(STUDENTS, {**base, "id": "WQD410002", "name": "With Details", "email": "with@example.test", **given})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(self.saved("WQD410002"), ("", "P7654321", "2 Jalan B"))
        blank = {"identityType": "", "identityNumber": "", "address": ""}
        response = self.client.post(STUDENTS, {**base, "id": "WQD410003", "name": "Without Details", "email": "without@example.test", **blank})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(self.client.get(f"{STUDENTS}WQD410003/").data["identityNumber"], "")


class ImportIdentityTests(IdentityTestCase):
    def workbook(self, header, *rows):
        book = Workbook()
        for row in (header, *rows):
            book.active.append(row)
        buffer = io.BytesIO()
        book.save(buffer)
        return SimpleUploadedFile("identity.xlsx", buffer.getvalue())

    def send(self, upload, dry_run=False, options=None):
        data = {"file": upload, "options": json.dumps(options or {"sendInvites": False})}
        if dry_run:
            data["dryRun"] = "true"
        response = self.client.post(IMPORT, data, format="multipart")
        self.assertIn(response.status_code, (200, 201), response.data)
        return response.data

    def row(self, matric, nric=None, passport=None, address=None):
        return [matric, f"Student {matric}", DS, f"{matric.lower()}@example.test", None, None, None, nric, passport, address]

    def test_nric_passport_and_address_are_imported(self):
        self.send(self.workbook(
            IMPORT_HEADERS,
            self.row("WQD420001", 990101145678, "-", "1 Jalan A\nKuala Lumpur"),
            self.row("WQD420002", "N/A", "a1234567", "Tiada"),
            self.row("WQD420003"),
        ))
        self.assertEqual(self.saved("WQD420001"), ("990101-14-5678", "", "1 Jalan A\nKuala Lumpur"))
        self.assertEqual(self.saved("WQD420002"), ("", "A1234567", ""))
        self.assertTrue(Student.objects.filter(matric_no="WQD420003").exists())

    def test_rows_with_both_or_a_bad_number_are_left_for_the_office(self):
        rows = (
            self.row("WQD420011", "990101-14-5678", "A1234567"),
            self.row("WQD420012", 10203145678),
            self.row("WQD420013", None, "A-12"),
            self.row("WQD420014", None, None, "x" * 2001),
        )
        checked = self.send(self.workbook(IMPORT_HEADERS, *rows), dry_run=True)["rows"]
        self.assertEqual({row["status"] for row in checked}, {"Invalid Field"})
        self.assertIn("both filled in", checked[0]["issue"])
        self.assertIn("12 digits", checked[1]["issue"])
        self.send(self.workbook(IMPORT_HEADERS, *rows))
        self.assertFalse(Student.objects.filter(matric_no__startswith="WQD42001").exists())
        kept = str(RegistryImportBatch.objects.get().to_public_dict())
        for number in ("990101-14-5678", "A1234567", "10203145678"):
            self.assertNotIn(number, kept)

    def test_a_registered_student_is_skipped_and_their_details_stay(self):
        StudentRegistry.objects.create(student=self.student, ic_number="990101-14-5678", address="Newer address")
        rows = self.send(self.workbook(
            IMPORT_HEADERS,
            self.row("WQD410001", None, None, "Old address"),
        ))["rows"]
        self.assertEqual((rows[0]["status"], rows[0]["result"]), ("Already Registered", "skipped"))
        rows = self.send(self.workbook(IMPORT_HEADERS, self.row("WQD410001", "1", "2")), dry_run=True)["rows"]
        self.assertEqual(rows[0]["status"], "Already Registered")
        self.assertEqual(self.saved(), ("990101-14-5678", "", "Newer address"))

    def test_the_office_extract_column_names_are_matched(self):
        header = ["Bil", "No. Matrik", "Nama Pelajar", "Program", "E-mel", "No. KP", "No. Pasport", "Alamat"]
        row = [1, "WQD420021", "Siti Aminah", DS, "siti@example.test", "000203-14-5678", None, "3 Jalan C"]
        layout = self.client.post(INSPECT, {"file": self.workbook(header, row)}, format="multipart").data
        self.assertEqual([layout["mapping"][key] for key in ("nric", "passport_number", "address")], [5, 6, 7])
        self.send(self.workbook(header, row), options={"mapping": layout["mapping"], "sendInvites": False})
        self.assertEqual(self.saved("WQD420021"), ("000203-14-5678", "", "3 Jalan C"))

    def test_an_nric_column_without_a_name_is_never_taken_for_a_phone(self):
        for numbers in (
            ("010203-14-5678", "020304-10-1234"), ("010203145678", "020304101234"), ("610203-14-5678", "620304-10-1234"), ("610203145678", "600304101234"),
            ("610203 14 5678", "010203 10 1234"), ("610203 - 14 - 5678", "010203 - 10 - 1234"),
            ("610203 145678", "010203 101234"), ("(610203) 14 5678", "601105 10 1234"),
        ):
            rows = [
                [f"WQD42005{n}", f"Student Number {word}", DS, f"no.header{n}@example.test", number]
                for n, (word, number) in enumerate(zip(("One", "Two"), numbers))
            ]
            data = {"file": self.workbook(*rows), "options": json.dumps({"hasHeader": False})}
            layout = self.client.post(INSPECT, data, format="multipart").data
            self.assertEqual((layout["mapping"]["email"], layout["mapping"]["phone"]), (3, None), numbers)

    def test_real_phone_numbers_without_a_column_name_are_still_found(self):
        for phone in ("012-3456789", "01123456789", "60123456789", "601123456789", "+601123456789", "628123456789", "639171234567",
                      "6011 1234 5678", "6011-1234 5678", "+60 12-345 6789", "60 12 345 6789", "011 1234 5678", "0065 9123 4567", "006591234567"):
            row = ["WQD420061", "Phone Owner", DS, "phone.owner@example.test", phone]
            data = {"file": self.workbook(row), "options": json.dumps({"hasHeader": False})}
            layout = self.client.post(INSPECT, data, format="multipart").data
            self.assertEqual(layout["mapping"]["phone"], 4, phone)

    def test_the_old_seven_column_template_is_still_ours(self):
        upload = self.workbook(IMPORT_HEADERS[:7], self.row("WQD420031")[:7])
        layout = self.client.post(INSPECT, {"file": upload}, format="multipart").data
        self.assertTrue(layout["layoutRecognised"])
        self.assertIsNone(layout["layoutToken"])
        self.send(self.workbook(IMPORT_HEADERS[:7], self.row("WQD420031")[:7]))
        self.assertTrue(Student.objects.filter(matric_no="WQD420031").exists())

    def test_reviewed_rows_with_a_two_line_address_import_whole(self):
        lines = [",".join(IMPORT_HEADERS), f'WQD420041,Two Lines,{DS},two.lines@example.test,,,,990101-14-5678,,"4 Jalan D; Seksyen 1\nPetaling Jaya"']
        self.send(SimpleUploadedFile("identity-reviewed.csv", "\n".join(lines).encode("utf-8")))
        self.assertEqual(self.saved("WQD420041"), ("990101-14-5678", "", "4 Jalan D; Seksyen 1\nPetaling Jaya"))
