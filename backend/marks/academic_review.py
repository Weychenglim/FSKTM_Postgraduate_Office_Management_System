"""Office records a verified academic decision without rewriting scores or reassigning tasks."""
from django.db import transaction
from django.utils import timezone

from accounts.authorization import can_correct_marks
from .completion_windows import lock_tasks
from .models import EvaluationTaskLifecycleAudit, MarkEntry
from .services import MarksStateConflict, entry_snapshot, submitted_marks_version
from .stage_corrections import stage_review_pending
from .stage_eligibility import profile_stage_eligibility
from .targeting import appointment_matches


def submitted_evidence(task):
    entry = task.mark_entry
    return {
        'taskId': task.pk, 'evaluator': task.evaluator.full_name, 'evaluatorId': task.evaluator_id,
        'total': str(entry.total_mark), 'lifecycle': task.lifecycle_status,
        'submittedAt': entry.submitted_at.isoformat() if entry.submitted_at else None,
        'currentAppointment': appointment_matches(task), 'version': submitted_marks_version(entry),
    }


def submitted_stage_evidence(task, submitted_ids):
    entry = getattr(task, 'mark_entry', None)
    if not entry or entry.status != 'SUBMITTED':
        return {}
    stage = profile_stage_eligibility(task.period, task.profile)
    decision = None
    if submitted_ids == [task.pk]:
        if stage.eligible and stage_review_pending(task):
            decision = 'CONFIRM_SUBMITTED_STAGE'
        elif stage.reason == 'STAGE_MISMATCH':
            decision = 'SET_ASIDE_SUBMISSION'
    return {'entryStatus': entry.status, 'registrationCheck': stage.reason or 'MATCH',
            'submittedDecision': decision, 'submissionVersion': submitted_marks_version(entry),
            'semesterId': task.period.academic_semester_id, 'periodId': task.period_id,
            'evaluationPeriod': task.period.name, 'evaluatorRole': task.evaluator_role}


@transaction.atomic
def record_decision(*, actor, reason, task_ids, official_id, revalidate):
    if not reason.strip() or not can_correct_marks(actor):
        raise MarksStateConflict("Recording this decision requires Marks correction permission and a reason.")
    tasks = lock_tasks(task_ids)
    entries = list(MarkEntry.objects.select_for_update().filter(task_id__in=task_ids).order_by('pk'))
    if (len(entries) != len(task_ids) or any(e.status != 'SUBMITTED' for e in entries)
            or (official_id is not None and official_id not in task_ids)):
        raise MarksStateConflict("The submitted evidence changed. Review the records again.")
    revalidate()
    for task in tasks:
        retain = task.pk == official_id
        held = stage_review_pending(task)
        if retain and len(tasks) > 1:
            # A separate registration decision is still required for a held winner.
            continue
        entry = task.mark_entry
        snapshot = entry_snapshot(entry, include_feedback=True)
        snapshot['officialTaskId'] = official_id
        if not retain:
            entry.status = MarkEntry.Status.SUPERSEDED
            entry.save(update_fields=['status', 'updated_at'])
            if task.lifecycle_status != 'RETIRED':
                task.lifecycle_status = 'RETIRED'
                task.retired_at, task.retired_by, task.retirement_reason = timezone.now(), actor, reason
                task.save(update_fields=['lifecycle_status', 'retired_at', 'retired_by', 'retirement_reason'])
            EvaluationTaskLifecycleAudit.objects.create(task=task, actor=actor, action='RETIRED',
                                                       reason=reason, entry_snapshot=snapshot)
        if held:
            EvaluationTaskLifecycleAudit.objects.create(task=task, actor=actor, action='STAGE_RESOLVED',
                                                       reason=reason, entry_snapshot=snapshot)
    return ({'submittedTaskIds': task_ids}, {'officialTaskId': official_id},
            {'taskIds': task_ids, 'supersededTaskIds': [pk for pk in task_ids if pk != official_id]})
