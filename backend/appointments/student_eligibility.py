"""Read Registry evidence for new appointment and evaluation work only."""
from django.core.exceptions import ObjectDoesNotExist

from accounts.eligibility import student_is_workflow_eligible as registry_eligible
from accounts.models import Student, StudentSemester, User
from accounts.semester_rules import LEAVE_OUTCOMES, NOT_REGISTERED, active_semester
from accounts.semesters import read


def supervisor_stage_issue(student, semester):
    """Require RP1 independently of the appointment that would otherwise establish it."""
    from accounts.project_stages import ON_PROJECT, P1, NOT_ANSWERED, STUDENT, project_stages

    if not semester or not semester.is_active:
        return "A new supervisor appointment requires an active academic semester."
    answer = project_stages(semester, [student.pk])[student.pk]
    if answer.state == ON_PROJECT and answer.stage == P1:
        return None
    if answer.reason == NOT_ANSWERED:
        return "Taking RP1 this semester? Confirm it on your dashboard before applying."
    if answer.source == STUDENT:
        return "You said you're not taking RP1 this semester. If that's wrong, request a correction on your dashboard."
    return ("You can't apply for a supervisor because your project stage isn't RP1 this semester. "
            "If that's incorrect, contact your Programme Coordinator.")


def supervisor_review_issue(application):
    if application.replaces_appointment_id:
        return None
    if supervisor_stage_issue(application.student, application.academic_semester):
        return "The student must have RP1 confirmed for the active application semester before this request can proceed."
    return None


def _active_students(semester):
    # A missing row is handled by stage checks. An explicit non-registration
    # blocks new work even when Registry still shows an Active student.
    rows = Student.objects.filter(status=Student.Status.ACTIVE, completion__isnull=True,
                                  user__is_active=True, user__role=User.Role.STUDENT)
    if semester:
        unavailable = StudentSemester.objects.filter(
            session=semester.session, term=semester.term, outcome__in=(*LEAVE_OUTCOMES, NOT_REGISTERED),
        )
        rows = rows.exclude(pk__in=unavailable.values('student_id'))
    return rows


def available_students(*, current_semester=...):
    semester = active_semester() if current_semester is ... else current_semester
    rows = _active_students(semester)
    if semester:
        # Registry accepts multiple spellings. Parse once per distinct intake,
        # retaining unknown labels just as the individual Registry check does.
        labels = rows.order_by().exclude(intake_semester='').values_list('intake_semester', flat=True).distinct()
        future = [label for label in labels if (intake := read(label)) and intake.key > semester.key]
        rows = rows.exclude(intake_semester__in=future)
    return rows


def student_is_workflow_eligible(student, *, current_semester=...):
    semester = active_semester() if current_semester is ... else current_semester
    return registry_eligible(student, current_semester=semester) and _active_students(semester).filter(
        pk=student.pk,
    ).exists()


def profile_student_is_workflow_eligible(profile):
    if not profile or not profile.student_id:
        return True  # Existing unlinked profile policy.
    try:
        return student_is_workflow_eligible(profile.student.student)
    except ObjectDoesNotExist:
        return False
