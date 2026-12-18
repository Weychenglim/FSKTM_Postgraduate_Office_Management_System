from django.core.exceptions import ObjectDoesNotExist

from .models import Lecturer, Student, User

_CURRENT_SEMESTER_UNSET = object()


def student_is_workflow_eligible(student, *, current_semester=_CURRENT_SEMESTER_UNSET):
    if not student or student.status != Student.Status.ACTIVE:
        return False
    from .semester_rules import active_semester, starts_later

    if not student.intake_semester:
        return True
    if current_semester is _CURRENT_SEMESTER_UNSET:
        current_semester = active_semester()
    return not starts_later(student, current_semester)


def _lecturer_is(user, *statuses):
    if not user or user.role != User.Role.LECTURER or not user.is_active:
        return False
    try:
        lecturer = user.lecturer
    except ObjectDoesNotExist:
        return False
    return lecturer.lifecycle_status in statuses


def user_is_assignable_lecturer(user):
    return _lecturer_is(user, Lecturer.Lifecycle.ACTIVE)


def user_can_finish_work(user):
    """A retiring lecturer gets nothing new but still finishes the work they hold."""
    return _lecturer_is(user, Lecturer.Lifecycle.ACTIVE, Lecturer.Lifecycle.RETIRING)


def profile_student_is_workflow_eligible(profile):
    if not profile or not profile.student_id:
        return True
    try:
        student = profile.student.student
    except ObjectDoesNotExist:
        return False
    return student_is_workflow_eligible(student)
