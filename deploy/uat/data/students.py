"""Contact details, files, supervisors and panel members for the first five students in the Registry."""
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from accounts.project_stages import project_stages, shown
from appointments.models import SupervisorApplication
from appointments.supervisor_handoff import approve_supervisor_application
from documents.models import DocumentType
from documents.services import create_document
from records import OFFICE, at, checked, details, on, pdf, staff, student

CONTACT = {
    "26009738": ("012-7714380", "030512-14-5073", "15 Jalan Universiti, 46200 Petaling Jaya, Selangor"),
    "26009755": ("013-2296145", "020827-10-5316", "8 Jalan Kerinchi Kiri, 59200 Kuala Lumpur"),
    "26009789": ("016-5038827", "030109-08-5642", "27 Jalan SS15/4, 47500 Subang Jaya, Selangor"),
    "26009806": ("019-3467102", "011130-01-5229", "42 Jalan Gasing, 46000 Petaling Jaya, Selangor"),
    "26009346": ("017-6620954", "020618-07-5184", "11 Jalan Telawi 2, 59100 Kuala Lumpur"),
}
NEW_PROJECTS = {
    "26009738": ("19773", "Checking Privacy Settings in Student Mobile Apps",
                 "This study will compare the default privacy settings of mobile apps used by students and suggest a clear checklist."),
    "26009789": ("18290", "Improving Password Habits with Short Reminders",
                 "This study will test whether short weekly reminders help students choose and keep stronger passwords."),
}
AI, CS = "15329", "16807"
# matric: (supervisor, panel member, coordinator)
PLAN = {
    "26009738": ("19773", "21256", CS),
    "26009755": ("18290", "19773", CS),
    "26009789": ("18290", "19773", CS),
    "26009806": ("18290", "21256", CS),
    "26009346": ("18295", "16812", AI),
}


def client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def done(answer):
    if answer.status_code >= 300:
        raise SystemExit(f"{answer.request['PATH_INFO']}: {answer.status_code} {answer.content.decode()[:400]}")
    return answer.json()


def fill(semester):
    office = client(User.objects.get(office_staff__staff_no=OFFICE))
    for matric, (phone, nric, address) in CONTACT.items():
        done(office.patch(f"/api/registry/students/{matric}/", dict(
            phone=phone, identityType="NRIC", identityNumber=nric, address=address), format="json"))

    coordinator = staff("16807")
    for matric, (number, title, abstract) in NEW_PROJECTS.items():
        lecturer, now = staff(number), timezone.now()
        application = SupervisorApplication.objects.create(
            student=student(matric), academic_semester=semester, proposed_supervisor=lecturer, research_title=title,
            research_area=lecturer.lecturer.specialization, research_abstract=abstract,
            submitted_at=now - timezone.timedelta(days=5), supervisor_decided_at=now - timezone.timedelta(days=2),
            status=SupervisorApplication.Status.PENDING_COORDINATOR)
        approve_supervisor_application(application_id=application.pk, actor=coordinator)

    kind = DocumentType.objects.get(code="supporting-document")

    def add(matric, title, name, sections, *when, by=None):
        person = student(matric)
        topic = SupervisorApplication.objects.filter(student=person).latest("pk").research_title
        actor = by or person.user
        content = pdf(title, [topic] + details(person), sections)
        with on(*when):
            create_document(actor=actor, uploader_role=actor.role, doc_type=kind, title=title, description="",
                            checked=checked(name, content, kind, by is not None), semester=semester, students=[person],
                            is_staff_file=False, audience="", programmes=[])

    for matric, short, day in (("26009738", "Adrian", 7), ("26009755", "Aisyah", 8), ("26009789", "Chew", 9), ("26009346", "Darshini", 10)):
        abstract = SupervisorApplication.objects.filter(student__matric_no=matric).latest("pk").research_abstract
        add(matric, "Research Proposal", f"{short}_Research_Proposal.pdf", [
            ("1. Purpose", [abstract]),
            ("2. Objectives", ["1. To review earlier work on the topic.", "2. To design a suitable method.",
                               "3. To evaluate the method and report its limits."]),
            ("3. Work plan", ["The literature review will be completed first, followed by data collection."])], 12, day, 10, 30)
        add(matric, "Literature Review Summary", f"{short}_Literature_Review_Summary.pdf", [
            ("Main points", ["The earlier studies were grouped by method, data and result."]),
            ("Gap", ["Few of the studies looked at postgraduate students in Malaysia."])], 12, day + 7, 15, 20)
    for matric, short in (("26009738", "Adrian"), ("26009789", "Chew")):
        add(matric, "Data Collection Plan", f"{short}_Data_Collection_Plan.pdf", [
            ("Data needed", ["Answers from a short online survey of volunteer students."]),
            ("Collection", ["The survey will stay open for two weeks. No names will be collected."])], 12, 22, 11, 10)
    add("26009806", f"Supervisor Meeting Notes, {at(12, 18):%B %Y}", "Meeting_Notes_Danial.pdf", [
        ("Discussed", ["The P1 report and the participant consent form."]),
        ("Next steps", ["1. Add the survey questions as an appendix.", "2. Prepare for the P1 presentation."])],
        12, 18, 14, 40, by=staff("18290"))


def appoint(matric, semester):
    supervisor, panel, coordinator = PLAN[matric]
    supervisor, panel, coordinator = client(staff(supervisor)), panel, client(staff(coordinator))
    person = student(matric)
    request = SupervisorApplication.objects.filter(student=person).latest("pk")
    if request.status != "APPROVED":
        before = project_stages(semester, [person.pk])[person.pk]
        if before.stage != "P1":
            result = done(coordinator.post("/api/registry/project-stages/change/", dict(
                semesterId=semester.pk, stage="P1", reason="OTHER", students=[dict(matric=matric, shown=shown(before))]), format="json"))
            if project_stages(semester, [person.pk])[person.pk].stage != "P1":
                raise SystemExit(f"{matric}: {result}")
        path = f"/api/appointments/supervisor/applications/{request.pk}/"
        if request.status == "SUBMITTED_TO_SUPERVISOR":
            done(supervisor.post(path + "supervisor-accept/", {}, format="json"))
        done(coordinator.post(path + "coordinator-approve/", {}, format="json"))
    made = done(supervisor.post("/api/appointments/panel/recommendations/", dict(
        studentId=matric, recommendedMemberId=panel, justification="Works in a related research area."), format="json"))
    path = f"/api/appointments/panel/recommendations/{made['id']}/"
    done(client(staff(panel)).post(path + "panel-accept/", {}, format="json"))
    done(coordinator.post(path + "coordinator-approve/", {}, format="json"))


def load_students(semester):
    fill(semester)
    for matric in PLAN:
        appoint(matric, semester)
