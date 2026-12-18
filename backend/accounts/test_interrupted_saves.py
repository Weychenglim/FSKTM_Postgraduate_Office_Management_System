"""When the database fails part-way, an action either finishes or changes nothing."""
from datetime import date
from unittest import mock

from django.core.cache import cache
from django.db import DatabaseError
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from academics.models import AcademicSemester
from accounts import graduation, registry_views, test_registry_import, test_retention_removal
from accounts.models import AccountChange, RegistryImportBatch, RetentionRemoval, Student, User
from accounts.test_registry_import import DS, HEADER, csv_file
from accounts.test_registry_semesters import make_student, semesters_for
from accounts.test_staff_accounts import StaffAccountsBase
from accounts.test_status_and_semester import FAST, NOW, OfficeActions
from accounts.test_student_lifecycle import make_semester

PASSWORD = "Initial-secure-password-482!"
NEXT_PASSWORD = "Chosen-secure-pass-8830!"
DOWN = DatabaseError("connection lost")


@FAST
class SignInTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="cut@example.test", password=PASSWORD, full_name="Cut Off", role=User.Role.STUDENT)
        self.client = APIClient(raise_request_exception=False)

    def sign_in(self):
        return self.client.post("/api/auth/login/", {"identifier": self.user.email, "password": PASSWORD}, format="json")

    def test_a_failed_sign_in_is_not_recorded(self):
        with mock.patch("accounts.views.issue_refresh", side_effect=DOWN):
            self.assertEqual(self.sign_in().status_code, 500)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.last_portal_login)

    def test_a_failed_renewal_keeps_the_session(self):
        self.sign_in()
        with mock.patch("accounts.session_tokens.CookieRefreshToken.outstand", side_effect=DOWN):
            self.assertEqual(self.client.post("/api/auth/refresh/", {}, format="json").status_code, 500)
        self.assertFalse(BlacklistedToken.objects.exists())
        self.assertEqual(self.client.post("/api/auth/refresh/", {}, format="json").status_code, 200)

    def test_a_failed_password_change_keeps_the_old_password(self):
        token = self.sign_in().data["token"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        body = {"current_password": PASSWORD, "new_password": NEXT_PASSWORD}
        with mock.patch("accounts.views.issue_refresh", side_effect=DOWN):
            self.assertEqual(self.client.post("/api/auth/me/change-password/", body, format="json").status_code, 500)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(PASSWORD))
        self.assertFalse(BlacklistedToken.objects.exists())
        self.assertEqual(OutstandingToken.objects.count(), 1)

        self.assertEqual(self.client.post("/api/auth/me/change-password/", body, format="json").status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(NEXT_PASSWORD))


@FAST
class GraduationTests(OfficeActions):
    def test_one_failed_save_does_not_stop_the_others(self):
        office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        make_semester(office, *NOW)
        for matric in ("IS1", "IS2", "IS3"):
            semesters_for(make_student(matric, intake="2025/2026 Semester I"), "Semester I, 2025/2026", "Semester II, 2025/2026", "Semester I, 2026/2027")
        self.client.force_authenticate(office)
        failing = Student.objects.get(matric_no="IS2").pk
        real = graduation._graduate_one

        def save(pk, *args):
            real(pk, *args)
            if pk == failing:
                raise DOWN

        with mock.patch("accounts.graduation._graduate_one", side_effect=save), self.assertLogs("accounts.graduation", "ERROR"):
            result = self.client.post(
                "/api/registry/graduation/graduate/",
                {"matrics": ["IS1", "IS2", "IS3"], "earlyApproved": ["IS1", "IS2", "IS3"], "lastSession": NOW[0], "lastTerm": NOW[1]},
                format="json",
            )
        self.assertEqual(result.status_code, 200)
        self.assertEqual([row["matric"] for row in result.data["graduated"]], ["IS1", "IS3"])
        self.assertEqual([(row["matric"], row["why"]) for row in result.data["skipped"]], [("IS2", graduation.NOT_SAVED)])
        self.assertEqual(Student.objects.get(matric_no="IS2").status, Student.Status.ACTIVE)


@FAST
class StaffAccountTests(StaffAccountsBase):
    def test_a_new_account_is_reported_when_its_link_is_not_recorded(self):
        real = AccountChange.objects.create

        def create(**values):
            if values["action"] == AccountChange.Action.LINK_SENT:
                raise DOWN
            return real(**values)

        with mock.patch.object(AccountChange.objects, "create", side_effect=create), self.assertLogs("accounts.staff_accounts", "ERROR"):
            response = self.create()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["activation"], "sent")


@FAST
class ImportTests(APITestCase):
    setUp = test_registry_import.RegistryImportTests.setUp
    _post = test_registry_import.RegistryImportTests._post

    def test_an_import_is_reported_when_its_unsent_emails_are_not_recorded(self):
        real = RegistryImportBatch.save

        def save(batch, *args, **kwargs):
            if "invitations_failed" in (kwargs.get("update_fields") or ()):
                raise DOWN
            return real(batch, *args, **kwargs)

        with mock.patch.object(RegistryImportBatch, "save", save), \
                mock.patch.object(registry_views, "send_activation_email", return_value=False), \
                self.assertLogs("accounts.registry_views", "ERROR"):
            response = self._post(csv_file([HEADER, f"WGA260001,Aisyah Rahman,{DS},aisyah@example.test,012-1"]))
        self.assertEqual(response.status_code, 201)
        self.assertTrue(Student.objects.filter(matric_no="WGA260001").exists())
        self.assertIs(response.data["rows"][0]["invitationSent"], False)


@FAST
class SemesterTests(APITestCase):
    def test_a_semester_is_not_created_without_its_record(self):
        office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        client = APIClient(raise_request_exception=False)
        client.force_authenticate(office)
        body = {
            "code": "S1-2829", "academicSession": "2028/2029", "term": "SEMESTER_I",
            "startsOn": date(2028, 10, 2).isoformat(), "endsOn": date(2029, 2, 2).isoformat(),
        }
        with mock.patch("academics.services._audit", side_effect=DOWN):
            self.assertEqual(client.post("/api/academics/semesters/", body, format="json").status_code, 500)
        self.assertFalse(AcademicSemester.objects.exists())
        self.assertEqual(client.post("/api/academics/semesters/", body, format="json").status_code, 201)


@FAST
class RemovalTests(APITestCase):
    student = test_retention_removal.RetentionRemovalTests.student

    def setUp(self):
        self.office = User.objects.create_user(email="office@example.test", password="pw", full_name="Office Person", role=User.Role.OFFICE_ADMIN)
        self.client.force_authenticate(self.office)

    def remove(self, *matrics):
        return self.client.post("/api/registry/retention/remove/", {"reference": "UM/ARKIB/2034/12", "students": list(matrics)}, format="json")

    def test_the_removal_record_is_made_with_the_first_student_removed(self):
        for matric in ("RR1", "RR2", "RR3"):
            self.student(matric, f"Person {matric}")
        failing = Student.objects.get(matric_no="RR1").pk
        real = RetentionRemoval.objects.create
        seen = []

        def create(**values):
            seen.append(values["records"])
            if len(seen) == 1:
                raise DOWN
            return real(**values)

        with mock.patch.object(RetentionRemoval.objects, "create", side_effect=create), self.assertLogs("accounts.retention", "ERROR"):
            result = self.remove("RR1", "RR2", "RR3")
        self.assertEqual(result.data, {"removed": 2, "failed": ["Person RR1"]})
        self.assertIsNone(Student.objects.get(pk=failing).data_removed_on)
        self.assertEqual(len(RetentionRemoval.objects.get().records), 2)

    def test_nothing_removed_leaves_no_removal_record(self):
        self.student("RR1", "Person RR1")
        with mock.patch("accounts.retention._remove_own_records", side_effect=DOWN), self.assertLogs("accounts.retention", "ERROR"):
            result = self.remove("RR1")
        self.assertEqual(result.data, {"removed": 0, "failed": ["Person RR1"]})
        self.assertFalse(RetentionRemoval.objects.exists())
