"""Additional Marks stage gate; never replaces workflow, scope or role checks."""

from collections import defaultdict
from dataclasses import dataclass

from accounts.project_stages import ON_PROJECT, project_stages
from appointments.student_eligibility import available_students


@dataclass(frozen=True)
class StageEligibility:
    eligible: bool
    reason: str = ""


def profile_stage_eligibility(period, profile):
    """Convenience gate for a single existing profile; never infer a matric link."""
    return period_stage_eligibility(period, [profile.student_id])[profile.student_id]


def period_stage_eligibility(period, student_ids):
    """Read-only decisions keyed by Student PK (None means an unlinked profile).

    Uses the effective Registry stage for the period's exact academic semester.
    Callers must retain existing eligibility checks and lock/recheck before writes;
    these decisions are snapshots, not permission to create or submit a task.
    """
    ids = set(student_ids)
    if not ids:
        return {}
    if not period.academic_semester_id:
        return {pk: StageEligibility(False, "PERIOD_SEMESTER_NOT_CONFIGURED") for pk in ids}
    if period.assessment not in {"P1", "P2"}:
        return {pk: StageEligibility(False, "PERIOD_STAGE_NOT_CONFIGURED") for pk in ids}
    linked_ids = ids - {None}
    stages = project_stages(period.academic_semester, linked_ids) if linked_ids else {}
    decisions = {}
    for pk in ids:
        if pk is None:
            decisions[pk] = StageEligibility(False, "STUDENT_NOT_LINKED")
            continue
        stage = stages[pk]
        if stage.state != ON_PROJECT:
            decisions[pk] = StageEligibility(False, stage.reason or stage.state)
        elif stage.stage != period.assessment:
            decisions[pk] = StageEligibility(False, "STAGE_MISMATCH")
        else:
            decisions[pk] = StageEligibility(True)
    return decisions


def assignment_key(task):
    return task.profile_id, task.period_id, task.evaluator_role


def monitoring_scope():
    """History may carry a verified final result without restoring the old assignment."""
    from django.db.models import Q
    return Q(lifecycle_status='ACTIVE') | Q(mark_entry__status='SUBMITTED')


def submission_index(tasks=None):
    """Include history and assignments outside the caller's evaluator/status filter."""
    from .models import EvaluationTask

    rows = EvaluationTask.objects.filter(mark_entry__status='SUBMITTED')
    if tasks is not None:
        rows = rows.filter(profile_id__in={t.profile_id for t in tasks},
                           period_id__in={t.period_id for t in tasks})
    result = defaultdict(list)
    for profile, period, role, pk in rows.order_by('pk').values_list(
            'profile_id', 'period_id', 'evaluator_role', 'pk'):
        result[profile, period, role].append(pk)
    return result


def uncontested_tasks(tasks, *, submissions=None):
    """Keep the single submitted fact or the unfinished work of a current owner."""
    from .targeting import matching_appointment_ids

    tasks = list(tasks)
    if submissions is None:
        submissions = submission_index(tasks)
    unfinished = [t for t in tasks if assignment_key(t) not in submissions
                  and getattr(getattr(t, 'mark_entry', None), 'status', None) != 'SUPERSEDED']
    if unfinished:
        available = set(available_students().filter(
            pk__in={t.profile.student_id for t in unfinished}).values_list('pk', flat=True))
        unfinished = [t for t in unfinished if t.profile.student_id in available]
    current = matching_appointment_ids(unfinished, allow_untracked=True)
    return [t for t in tasks if t.pk in current or submissions.get(assignment_key(t)) == [t.pk]]


def stage_ready_ids(tasks):
    """Check unfinished tasks once per semester and assessment."""
    from .stage_corrections import stage_review_pending

    allowed, groups = set(), defaultdict(list)
    for task in tasks:
        groups[task.period.academic_semester_id, task.period.assessment].append(task)
    for group in groups.values():
        decisions = period_stage_eligibility(group[0].period,
            [task.profile.student_id for task in group])
        for task in group:
            if decisions[task.profile.student_id].eligible and not stage_review_pending(task):
                allowed.add(task.pk)
    return allowed


def stage_monitoring_tasks(tasks, *, submissions=None):
    """Preserve submitted facts during stage review. Never count a disputed role."""
    tasks = uncontested_tasks(tasks, submissions=submissions)
    submitted = {t.pk for t in tasks if getattr(getattr(t, 'mark_entry', None), 'status', None) == 'SUBMITTED'}
    ready = stage_ready_ids(t for t in tasks if t.pk not in submitted)
    return [t for t in tasks if t.pk in submitted or t.pk in ready]
