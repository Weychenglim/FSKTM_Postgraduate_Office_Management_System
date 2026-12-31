"""Synthetic people, teaching assignments and project proposals for local testing."""
from datetime import timedelta
import secrets

from django.contrib.auth.models import Permission
from django.core.management import call_command
from django.utils import timezone

from academics import capacity_services as capacity
from academics.operational_periods import create_period, mutate_period, set_enforcement
from academics.services import activate_semester, create_semester
from accounts.models import (Coordinator, Lecturer, OfficeStaff, Panel, ProjectRegistration, Student,
                             StudentRegistry, StudentSemester, Supervisor, User)
from accounts.semesters import Semester, SEMESTER_I, SEMESTER_II, nth_normal, seeded_semesters
from announcements.models import Announcement
from announcements.views import _fan_out
from appointments.models import SupervisorApplication
from appointments.supervisor_handoff import approve_supervisor_application
from dashboard.calendar_publication import publication_state, publish_calendar
from dashboard.models import SemesterTimeline, SemesterTimelineEntry

AI = "Artificial Intelligence"
DS = "Data Science"
CS = "Cyber Security"
SE = "Software Engineering"
IS = "Information System"
CST = "Computer System & Technology"

# Coordinator first, then three lecturers per programme.
STAFF = {
    AI: [
        ("Suraya binti Kamarul", AI, "Knowledge representation"),
        ("Arvin Raj Menon", AI, "Natural language processing"),
        ("Chong Wei Ning", AI, "Computer vision"),
        ("Siti Maryam binti Idris", SE, "Machine learning systems"),
    ],
    DS: [
        ("Teoh Jia Min", IS, "Business analytics"),
        ("Faizal bin Nordin", IS, "Time series forecasting"),
        ("Priyanka Devi Nair", IS, "Spatial analytics"),
        ("Low Jun Sheng", SE, "Data engineering"),
    ],
    CS: [
        ("Khairul Anwar bin Latif", CST, "Network security"),
        ("Sharmila Ravi Kumar", CST, "Security awareness"),
        ("Goh Mei Shan", SE, "Software assurance"),
        ("Amirul Hakim bin Rashid", CST, "Access management"),
    ],
}
STUDENTS = {
    AI: ["Nur Alia binti Roslan", "Lim Kai Wen", "Darshini Mohan", "Farhan bin Iskandar",
         "Yap Hui Xin", "Nadia Sofea binti Zaki", "Rishi Anand", "Tang Yu Han"],
    DS: ["Tan Xin Yi", "Muhammad Izzat bin Halim", "Kavitha Suresh", "Lee Zhi Wei",
         "Irfan Syafiq bin Azmi", "Saraswathi Kumar", "Ng Jia En", "Hana Amani binti Farid"],
    CS: ["Adrian Liew Jin Hao", "Aisyah binti Ridzuan", "Naveen Raj Pillai", "Chew Li Ting",
         "Danial bin Shukri", "Nur Huda binti Mazlan", "Koh Wen Jie", "Vikram Selvan"],
}
PROJECTS = {
    AI: [
        ("Classifying bilingual library enquiries", "compare language models on Malay and English enquiries"),
        ("Identifying leaf disease in low light", "measure classification accuracy across lighting conditions"),
        ("Monitoring model drift in waste sorting", "compare alerts after changes in packaging design"),
    ],
    DS: [
        ("Forecasting campus shuttle demand", "compare weekly forecasts against passenger counts"),
        ("Mapping access to study spaces", "measure walking distance from residential colleges"),
        ("Improving sensor data quality", "evaluate missing data checks on building energy readings"),
    ],
    CS: [
        ("Evaluating security briefings for new students", "measure recall after short training sessions"),
        ("Reviewing privacy notices in mobile apps", "compare notice clarity across accessibility levels"),
        ("Auditing access reviews in university teams", "measure delays in closing inactive accounts"),
    ],
}


def publish(office, current, now):
    semester = create_semester(actor=office, academic_session=current.session, term=current.term,
                               starts_on=timezone.localdate(now) - timedelta(days=49),
                               ends_on=timezone.localdate(now) + timedelta(days=77))
    plan = capacity.create_capacity_plan(semester=semester, actor=office)
    for person in Lecturer.objects.filter(supervisor__isnull=False):
        capacity.update_capacity_entry(
            plan, lecturer=person, actor=office, supervisor_limit=person.supervisor.max_supervisees,
            panel_limit=person.panel.max_appointments,
            expected_fingerprint=capacity.capacity_plan_content_fingerprint(plan))
    capacity.publish_capacity_plan(plan, actor=office, reason="Semester teaching allocations",
                                   expected_fingerprint=capacity.capacity_plan_content_fingerprint(plan))
    semester = activate_semester(semester, actor=office, reason="Open postgraduate registration")
    timeline = SemesterTimeline.objects.create(academic_semester=semester, uploaded_by=office,
                                               semester=semester.get_term_display(), session=current.session)
    for step, (activity, title, owner, days) in enumerate([
        ("SUPERVISOR_APPLICATION", "Submit a supervisor application", "STUDENT", 21),
        ("PANEL_RECOMMENDATION", "Recommend a project panel", "LECTURER", 35),
    ], 1):
        start, end = now - timedelta(days=7), now + timedelta(days=days)
        entry = SemesterTimelineEntry.objects.create(
            timeline=timeline, step=step, display_order=step, level="P1", title=title,
            detail=title + " through the postgraduate portal.", target_roles=[owner, "OFFICE_STAFF"],
            action_owner=owner.title(), deadline_start=timezone.localdate(start), deadline_end=timezone.localdate(end))
        period = create_period(actor=office, semester=semester, timeline_entry_id=entry.pk,
                               values=dict(activity=activity, name=title, opens_at=start, closes_at=end))
        mutate_period(actor=office, period=period, action="PUBLISH", expected_revision=period.revision, confirm_started=True)
        set_enforcement(actor=office, semester=semester, activity=activity, enabled=True,
                        reason="Apply published research project deadlines")
    publish_calendar(semester, office, publication_state(timeline, office)["reviewToken"])
    return semester


def seed(student_domain="siswa.um.edu.my", staff_domain="um.edu.my", *, student_scenarios=None):
    now = timezone.now()
    today = timezone.localdate(now)
    year = today.year - (today.month < 10)
    current = Semester(year, SEMESTER_I if today.month >= 10 or today.month <= 2 else SEMESTER_II)
    previous = Semester(year - 1, SEMESTER_II) if current.term == SEMESTER_I else Semester(year, SEMESTER_I)
    rows = []

    def account(name, role, number, scenario):
        domain = student_domain if role == User.Role.STUDENT else staff_domain
        first, *_, last = name.lower().split()
        email = f"{first}.{last}{number[-2:]}@{domain}"
        password = secrets.token_urlsafe(15)
        user = User.objects.create_user(email=email, password=password, full_name=name, role=role)
        rows.append(f"| {name} | {role} | {scenario} | {number} | {email} | `{password}` |")
        return user

    for i, name in enumerate(["Nor Adilah binti Hamdan", "Wong Pei Yee"]):
        number = ("18372", "21485")[i]
        staff = account(name, User.Role.OFFICE_ADMIN, number, "Standard access" if i else "Marks correction")
        OfficeStaff.objects.create(user=staff, staff_no=number, department="Postgraduate Office",
                                   position="Administrative Assistant" if i else "Assistant Registrar")
        if not i:
            office = staff
            office.user_permissions.add(Permission.objects.get(content_type__app_label="marks", codename="change_markentry"))

    teachers = {}
    for group, (course, people) in enumerate(STAFF.items()):
        programme = f"MASTER OF {course.upper()} (COURSEWORK)"
        teachers[course] = []
        for i, (name, department, area) in enumerate(people):
            number = str(15329 + group * 739 + i * 1483)
            user = account(name, User.Role.LECTURER if i else User.Role.COORDINATOR, number, course)
            teachers[course].append(user)
            lecturer = Lecturer.objects.create(user=user, staff_no=number, programme=programme,
                department="Department of " + department, title="Dr." if i else "Associate Professor Dr.",
                specialization=area)
            if i:
                Supervisor.objects.create(lecturer=lecturer, max_supervisees=(6, 4, 2)[i-1])
                Panel.objects.create(lecturer=lecturer, max_appointments=6+i)
            else:
                Coordinator.objects.create(lecturer=lecturer, programme_managed=programme,
                                           appointed_date=today - timedelta(days=120))

    semester = publish(office, current, now)
    for group, (course, names) in enumerate(STUDENTS.items()):
        coordinator, *lecturers = teachers[course]
        for i, name in enumerate(names):
            intake = current if i < 4 else previous if i < 6 else Semester(year-1, current.term)
            entry_year = intake.year + (intake.term == SEMESTER_II)
            number = f"{entry_year % 100:02d}{9312 + group*213 + i*17:06d}"
            stage = ["New application", "Awaiting lecturer", "Awaiting coordinator",
                     "New application", "Supervisor appointed", "Supervisor appointed",
                     "Supervisor appointed", "Ready for registry review"][i]
            stage = (student_scenarios or {}).get(number, stage)
            user = account(name, User.Role.STUDENT, number, f"{course} / {stage}")
            student = Student.objects.create(user=user, matric_no=number, intake_semester=intake.label,
                                              programme=coordinator.lecturer.programme)
            StudentRegistry.objects.create(student=student, current_semester=current.label,
                                            expected_completion=nth_normal(intake, 3).label)
            for term in seeded_semesters(intake.label, current.label):
                StudentSemester.objects.create(student=student, session=term.session, term=term.term, created_by=office)
            if i != 7:
                ProjectRegistration.objects.create(student=student, academic_semester=semester, stage='P1')
            if i in (0, 3, 7):
                continue
            idx = (i-1) % 3
            title, aim = PROJECTS[course][idx]
            application = SupervisorApplication.objects.create(
                student=student, academic_semester=semester, proposed_supervisor=lecturers[idx],
                research_title=title + (" using a pilot dataset" if i < 4 else ""),
                research_area=lecturers[idx].lecturer.specialization,
                research_abstract=f"This study will {aim}. A pilot will establish a baseline before a separate evaluation on held-out data.",
                submitted_at=now - timedelta(days=i),
                supervisor_decided_at=None if i == 1 else now - timedelta(hours=12),
                status=SupervisorApplication.Status.SUBMITTED_TO_SUPERVISOR if i == 1
                else SupervisorApplication.Status.PENDING_COORDINATOR)
            if i >= 4:
                approve_supervisor_application(application_id=application.pk, actor=coordinator)

    call_command("seed_letters")
    notice = Announcement.objects.create(created_by=office, created_by_name=office.full_name, publish_at=now,
        title="Research project registration is open", expires_at=now + timedelta(days=21),
        content="Check your programme and intake in the student registry before applying. See the semester calendar for supervisor and panel deadlines.")
    _fan_out(notice)
    return rows
