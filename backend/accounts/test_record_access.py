from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from appointments.models import PanelRecommendation, StudentResearchProfile, SupervisorApplication
from marks.models import EvaluationPeriod, EvaluationTask, Rubric

from .models import Coordinator, Lecturer, Student, User

AI = "MASTER OF ARTIFICIAL INTELLIGENCE (COURSEWORK)"
DS = "MASTER OF DATA SCIENCE (COURSEWORK)"


class RecordAccessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        now = timezone.now()
        cls.supervisor = cls.lecturer("access-sup", AI)
        cls.nominee = cls.lecturer("access-nominee", AI)
        cls.evaluator = cls.lecturer("access-evaluator", AI)
        cls.proposed = cls.lecturer("access-proposed", AI)
        cls.unrelated = cls.lecturer("access-unrelated", AI)
        cls.ds_lecturer = cls.lecturer("access-ds", DS)
        cls.ai_coordinator = cls.lecturer("access-coord", AI, role=User.Role.COORDINATOR)
        Coordinator.objects.create(lecturer=cls.ai_coordinator.lecturer, programme_managed=AI)

        user = User.objects.create_user(email="access-student@example.test", password="x", full_name="Access Student", role=User.Role.STUDENT)
        cls.student = Student.objects.create(user=user, matric_no="ACCESS001", programme=DS, intake_semester="2026/2027 Semester I")
        profile = StudentResearchProfile.objects.create(
            student=user, matric_no="ACCESS001", student_name="Access Student", programme=DS,
            semester="Semester I 2026/2027", proposed_topic="Access topic", research_area="Data",
            abstract="Access abstract.", supervisor=cls.supervisor,
        )
        PanelRecommendation.objects.create(
            profile=profile, supervisor=cls.supervisor, recommended_member=cls.nominee,
            status=PanelRecommendation.Status.SUBMITTED_TO_PANEL, submitted_at=now - timedelta(days=1),
        )
        SupervisorApplication.objects.create(
            student=cls.student, proposed_supervisor=cls.proposed, research_title="Access research",
            research_abstract="Access abstract.", status=SupervisorApplication.Status.SUBMITTED_TO_SUPERVISOR,
            submitted_at=now - timedelta(days=2),
        )
        rubric = Rubric.objects.create(name="Access Rubric", code="access-rubric")
        period = EvaluationPeriod.objects.create(
            name="Access Period", assessment="P1", semester="Semester 1 2026/2027", rubric=rubric,
            closes_at=now + timedelta(days=5), is_open=True,
        )
        EvaluationTask.objects.create(profile=profile, evaluator=cls.evaluator, period=period, evaluator_role=EvaluationTask.EvaluatorRole.PANEL)

    @classmethod
    def lecturer(cls, name, programme, role=User.Role.LECTURER):
        user = User.objects.create_user(email=f"{name}@example.test", password="x", full_name=name.title(), role=role)
        Lecturer.objects.create(user=user, staff_no=name.upper(), programme=programme)
        return user

    def setUp(self):
        cache.clear()

    def record_status(self, user):
        self.client.force_authenticate(user)
        base = f"/api/registry/students/{self.student.matric_no}/"
        return [self.client.get(base + suffix).status_code for suffix in ("", "semesters/", "links/")]

    def test_a_related_lecturer_from_another_programme_opens_the_record(self):
        for user in (self.nominee, self.evaluator, self.proposed, self.supervisor):
            with self.subTest(user=user.full_name):
                self.assertEqual(self.record_status(user), [200, 200, 200])

    def test_an_unrelated_lecturer_from_another_programme_cannot(self):
        self.assertEqual(self.record_status(self.unrelated), [404, 404, 404])

    def test_a_lecturer_in_the_programme_still_opens_it(self):
        self.assertEqual(self.record_status(self.ds_lecturer), [200, 200, 200])

    def test_a_coordinator_of_another_programme_cannot(self):
        self.assertEqual(self.record_status(self.ai_coordinator), [404, 404, 404])

    def test_the_list_keeps_the_programme_scope(self):
        self.client.force_authenticate(self.nominee)
        rows = self.client.get("/api/registry/students/").data
        rows = rows.get("results", rows) if isinstance(rows, dict) else rows
        self.assertNotIn(self.student.matric_no, [row["id"] for row in rows])

    def test_links_carry_documents_only(self):
        self.client.force_authenticate(self.nominee)
        links = self.client.get(f"/api/registry/students/{self.student.matric_no}/links/").data
        self.assertEqual(set(links), {"files", "announcements", "letters"})
        self.assertIsNone(links["letters"])
