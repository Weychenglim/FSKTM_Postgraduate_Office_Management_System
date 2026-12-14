"""Only a value that is already used is reported as a duplicate."""
from importlib import import_module
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import override_settings
from rest_framework.test import APITestCase

from . import registry_views
from .db_errors import NOT_SAVED
from .models import Student, User
from .programmes import APPROVED_PROGRAMMES

STUDENT = {"id": "DUP26001", "name": "Siti Aminah", "email": "siti.aminah@example.test", "programme": APPROVED_PROGRAMMES[0]}
STAFF = {
    "role": User.Role.LECTURER, "name": "Dr. Rahim", "email": "rahim@example.test", "staffId": "DUP-LEC-1",
    "department": "Department of Information Systems", "duties": ["Supervisor"], "sendActivation": False,
}


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class DuplicateErrorTests(APITestCase):
    def setUp(self):
        self.office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office", role=User.Role.OFFICE_ADMIN)
        self.client.force_authenticate(self.office)

    def add_student(self):
        return self.client.post("/api/registry/students/", STUDENT, format="json")

    def add_staff(self):
        return self.client.post("/api/registry/staff/", STAFF, format="json")

    def import_student(self):
        lines = f"student_id,full_name,programme,email,phone\nDUP26002,Tan Wei,{APPROVED_PROGRAMMES[0]},tan.wei@example.test,"
        return self.client.post(
            "/api/registry/students/import/", {"file": SimpleUploadedFile("intake.csv", lines.encode(), "text/csv")}, format="multipart",
        )

    def leave_old_columns(self):
        with connection.cursor() as cursor:
            cursor.execute("SET CONSTRAINTS ALL IMMEDIATE")
            for column in ("announcement_alerts", "weekly_summary"):
                cursor.execute(f"ALTER TABLE accounts_user ADD COLUMN {column} boolean NOT NULL DEFAULT true")
                cursor.execute(f"ALTER TABLE accounts_user ALTER COLUMN {column} DROP DEFAULT")

    def test_an_old_column_is_not_reported_as_a_duplicate(self):
        self.leave_old_columns()
        with self.assertLogs("accounts", "ERROR"):
            student, staff, imported = self.add_student(), self.add_staff(), self.import_student()
        self.assertEqual((student.status_code, student.data), (500, {"error": NOT_SAVED}))
        self.assertEqual((staff.status_code, staff.data), (500, {"error": NOT_SAVED}))
        self.assertEqual(imported.data["rows"][0]["issue"], "the record could not be saved")
        self.assertEqual(User.objects.count(), 1)

    def test_the_migration_removes_the_old_columns(self):
        self.leave_old_columns()
        with connection.cursor() as cursor:
            cursor.execute(import_module("accounts.migrations.0031_drop_leftover_switches").DROP)
            cursor.execute(import_module("accounts.migrations.0031_drop_leftover_switches").DROP)
        self.assertEqual(self.add_student().status_code, 201)
        self.assertEqual(self.add_staff().status_code, 201)
        self.assertEqual(self.import_student().data["batch"]["created"], 1)

    def test_a_value_taken_at_the_last_moment_is_still_a_duplicate(self):
        real = registry_views._register_student

        def taken_first(data):
            User.objects.create_user(email=data["email"], password="pw", full_name="Faster", role=User.Role.STUDENT)
            return real(data)

        with patch.object(registry_views, "_register_student", taken_first):
            self.assertEqual(self.add_student().status_code, 409)
            row = self.import_student().data["rows"][0]
        self.assertIn("registered during the import", row["issue"])
        self.assertFalse(Student.objects.exists())

    def test_an_email_taken_while_correcting_a_record_changes_nothing(self):
        self.assertEqual(self.add_student().status_code, 201)
        saved_again = Student.refresh_from_db

        def taken_first(student, *args, **kwargs):
            User.objects.get_or_create(email="new.address@example.test", defaults={"full_name": "Faster", "role": User.Role.STUDENT})
            return saved_again(student, *args, **kwargs)

        with patch.object(Student, "refresh_from_db", taken_first):
            response = self.client.patch(
                f"/api/registry/students/{STUDENT['id']}/", {"name": "Siti Baru", "email": "new.address@example.test"}, format="json",
            )
        self.assertEqual((response.status_code, response.data), (400, {"email": ["An account with this email already exists."]}))
        self.assertEqual(Student.objects.get().user.full_name, STUDENT["name"])
