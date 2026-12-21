"""Release appointments from an RP2 attempt when Registry advances to Completed."""

from collections import Counter, defaultdict

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from academics.models import AcademicSemester
from academics.services import SemesterConflict
from accounts.models import Student
from accounts.project_stages import (
    COMPLETED, NO_SEMESTER_ROW, ON_LEAVE, P2, UNREGISTERED, project_stages,
)
from . import appointment_lifecycle, co_supervision
from .models import CoSupervisorAppointment, PanelAppointment, SupervisorAppointment


_ROLES = (
    # Close supporting appointments before primary supervision closes pending nominations.
    (CoSupervisorAppointment, "student_id", "supervisor_id", "nomination"),
    (SupervisorAppointment, "student_id", "supervisor_id", "application"),
    (PanelAppointment, "profile__student_id", "panel_member_id", "recommendation"),
)


def _older_appointments(semester, model, student_field, source):
    source_semester = f"{source}__academic_semester"
    return model.objects.filter(status=model.Status.ACTIVE).filter(
        Q(**{f"{source_semester}__starts_on__lt": semester.starts_on})
        | Q(**{f"{source_semester}__isnull": True}, appointment_date__lt=semester.starts_on)
    ).exclude(**{f"{student_field}__isnull": True}).order_by()


def _prior_semesters(semester):
    return list(AcademicSemester.objects.filter(starts_on__lt=semester.starts_on).order_by("-starts_on"))


def _completion_terms(semester, prior, student_ids, *, forecast=False, review=False):
    """Map students to the rollover when their RP2 appointments became due for release."""
    if not student_ids:
        return {}

    target = project_stages(semester, student_ids)
    candidates = {pk for pk, answer in target.items() if answer.state == COMPLETED}
    if forecast and semester.term != AcademicSemester.Term.SPECIAL:
        # Registry adds missing STUDIED rows for active students at normal rollover.
        candidates.update(pk for pk, answer in target.items()
                          if answer.reason == NO_SEMESTER_ROW and answer.record_id is None)

    finished = {}
    completion = dict.fromkeys(candidates, semester)
    for previous in prior:
        if not candidates or previous.lifecycle_status == AcademicSemester.Lifecycle.DRAFT:
            break
        stages = project_stages(previous, candidates)
        finished.update((pk, completion[pk]) for pk, answer in stages.items() if answer.stage == P2)
        # Keep a missed release visible in later terms without flagging appointments
        # made since completion. Only the original rollover can close them automatically.
        if review:
            completion.update((pk, previous) for pk, answer in stages.items() if answer.state == COMPLETED)
        # Registry carries RP2 over leave and non-registration. A Special
        # Semester can also show Completed only after late registration.
        candidates = {pk for pk, answer in stages.items()
                      if answer.reason in (ON_LEAVE, UNREGISTERED)
                      or (answer.state == COMPLETED and (review or previous.term == AcademicSemester.Term.SPECIAL))}
    return finished


def expected_rp2_releases(semester, user_ids):
    """Return forecast role counts. Live workload and reservations stay intact."""
    supervisor, panel = Counter(), Counter()
    if semester.lifecycle_status != AcademicSemester.Lifecycle.DRAFT or semester.ends_on < timezone.localdate():
        return supervisor, panel
    prior = _prior_semesters(semester)
    if not prior or prior[0].lifecycle_status == AcademicSemester.Lifecycle.DRAFT:
        return supervisor, panel

    assignments = [
        list(_older_appointments(semester, model, student_field, source)
             .filter(**{f"{lecturer_field}__in": user_ids}).values_list(student_field, lecturer_field))
        for model, student_field, lecturer_field, source in _ROLES
    ]
    # Registry settles semester leave before moving students at activation.
    returning_students = Student.objects.filter(
        pk__in={pk for rows in assignments for pk, _ in rows},
        status__in=(Student.Status.ACTIVE, Student.Status.DEFERRED),
    ).values_list("pk", flat=True)
    finished = _completion_terms(semester, prior, set(returning_students), forecast=True)
    for counter, rows in zip((supervisor, supervisor, panel), assignments):
        counter.update(lecturer_id for pk, lecturer_id in rows if pk in finished)
    return supervisor, panel


def completed_rp2_appointments(semester, *, moved_ids=None, review=False):
    """Yield old active appointments due for release, supporting supervisors first."""
    prior = _prior_semesters(semester)
    if not prior or prior[0].lifecycle_status == AcademicSemester.Lifecycle.DRAFT:
        return

    student_ids = set()
    for model, field, _, source in _ROLES:
        rows = _older_appointments(semester, model, field, source)
        if moved_ids is not None:
            rows = rows.filter(**{f"{field}__in": moved_ids})
        student_ids.update(rows.values_list(field, flat=True))
    finished = _completion_terms(semester, prior, student_ids, review=review)
    if not review and finished:
        locked = Student.objects.select_for_update().filter(pk__in=finished).order_by("pk")
        finished = _completion_terms(semester, prior, set(locked.values_list("pk", flat=True)))
    by_term = defaultdict(set)
    for pk, term in finished.items():
        by_term[term].add(pk)
    for term, ids in by_term.items():
        for model, field, _, source in _ROLES:
            rows = _older_appointments(term, model, field, source)
            yield model, rows.filter(**{f"{field}__in": ids}).order_by("pk")


@transaction.atomic
def release_completed_rp2_appointments(semester, *, actor, moved_ids=None):
    """Check all students at activation, or only the students in a manual move."""
    if moved_ids is not None and not moved_ids:
        return
    semester = AcademicSemester.objects.select_for_update().get(pk=semester.pk)
    if not semester.is_active:
        raise SemesterConflict("The semester is no longer active. Reload and try again.")
    reason = f"RP2 appointment released at rollover to {semester.label} after Registry showed Completed."

    for model, rows in completed_rp2_appointments(semester, moved_ids=moved_ids):
        for appointment_id in rows.values_list("pk", flat=True):
            values = {"appointment_id": appointment_id, "actor": actor,
                      "outcome": model.EndOutcome.COMPLETED, "reason": reason}
            try:
                if model is CoSupervisorAppointment:
                    co_supervision.end_appointment(**values)
                else:
                    appointment_lifecycle.end_appointment(model=model, **values)
            except (appointment_lifecycle.AppointmentLifecycleConflict, co_supervision.CoSupervisionConflict) as exc:
                raise SemesterConflict(f"Could not release the completed RP2 appointment. {exc}") from exc
