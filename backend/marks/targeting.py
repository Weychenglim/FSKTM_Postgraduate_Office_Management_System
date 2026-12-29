"""Programme and official-role eligibility shared by preview and task creation."""

from dataclasses import dataclass

from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.utils import timezone

from accounts.eligibility import student_is_workflow_eligible, user_is_assignable_lecturer
from accounts.models import Student
from accounts.semester_rules import active_semester
from appointments.student_eligibility import available_students
from appointments.models import PanelAppointment, StudentResearchProfile, SupervisorAppointment
from .models import EvaluationTask, MarkEntry
from .stage_eligibility import period_stage_eligibility


def normalize_targeting(scope, programmes, roles):
    if scope not in {"ALL", "SELECTED"}:
        raise ValidationError("Programme scope must be ALL or SELECTED.")
    if not isinstance(programmes, list) or any(
        not isinstance(value, str) or not value.strip() or len(value.strip()) > 255
        for value in programmes
    ):
        raise ValidationError("Programmes must be a list of nonblank programme names.")
    names = {}
    for value in programmes:
        names.setdefault(value.strip().casefold(), value.strip())
    if scope == "SELECTED" and not names:
        raise ValidationError("Select at least one programme.")
    if not isinstance(roles, list) or not roles or any(
        role not in ("SUPERVISOR", "PANEL") for role in roles
    ):
        raise ValidationError("Select Supervisor, Panel, or both evaluator roles.")
    return scope, list(names.values()) if scope == "SELECTED" else [], list(dict.fromkeys(roles))


def normalize_period_targeting(period):
    period.programme_scope, period.programmes, period.evaluator_roles = normalize_targeting(
        period.programme_scope, period.programmes, period.evaluator_roles,
    )


def programme_matches(period, programme):
    return period.programme_scope == "ALL" or programme.strip().casefold() in {
        name.strip().casefold() for name in period.programmes
    }


def profile_student(profile):
    if not profile.student_id:
        return None
    try:
        return profile.student.student
    except ObjectDoesNotExist:
        return None


def profile_programme(profile):
    student = profile_student(profile)
    if profile.student_id:
        return student.programme.strip() if student else ""
    return profile.programme.strip()


def profile_in_scope(period, profile, role=None):
    return programme_matches(period, profile_programme(profile)) and (
        role is None or role in period.evaluator_roles
    )


def programme_options():
    values = list(Student.objects.values_list("programme", flat=True))
    values.extend(StudentResearchProfile.objects.values_list("programme", flat=True))
    names = {}
    for value in sorted(values):
        if value.strip():
            names.setdefault(value.strip().casefold(), value.strip())
    return sorted(names.values(), key=str.casefold)


@dataclass
class Recipient:
    profile: StudentResearchProfile
    student: Student | None
    evaluator: object
    role: str

    @property
    def key(self):
        return self.profile.pk, self.evaluator.pk, self.role


def submitted_assignments(period):
    return EvaluationTask.objects.filter(period=period, mark_entry__status=MarkEntry.Status.SUBMITTED)


def other_role_tasks(task):
    return EvaluationTask.objects.filter(
        period_id=task.period_id, profile_id=task.profile_id, evaluator_role=task.evaluator_role,
    ).exclude(pk=task.pk)


def has_other_submission(task):
    return other_role_tasks(task).filter(mark_entry__status=MarkEntry.Status.SUBMITTED).exists()


def matching_appointment_ids(tasks, *, allow_untracked=False):
    """Return task IDs with the current owner, checking appointment history in bulk."""
    matched = set()
    for role, model, subject, owner in (
        ('SUPERVISOR', SupervisorAppointment, 'student_id', 'supervisor_id'),
        ('PANEL', PanelAppointment, 'profile_id', 'panel_member_id'),
    ):
        subjects = {t.pk: t.profile.student_id if role == 'SUPERVISOR' else t.profile_id
                    for t in tasks if t.evaluator_role == role}
        if not subjects:
            continue
        tracked, active = set(), set()
        history = model.objects.filter(**{f'{subject}__in': set(subjects.values())})
        for key, evaluator_id, status in history.values_list(subject, owner, 'status'):
            tracked.add(key)
            if status == 'ACTIVE':
                active.add((key, evaluator_id))
        for task in tasks:
            if task.pk in subjects:
                key = subjects[task.pk]
                if (key, task.evaluator_id) in active or (allow_untracked and key not in tracked):
                    matched.add(task.pk)
    return matched


def appointment_matches(task, *, allow_untracked=False):
    return task.pk in matching_appointment_ids([task], allow_untracked=allow_untracked)


def official_assignment_blocked(period, profile, role):
    """A replacement must not duplicate a submission or bypass held work for this role."""
    from .stage_corrections import assignment_stage_review_pending
    return submitted_assignments(period).filter(profile=profile, evaluator_role=role).exists() or EvaluationTask.objects.filter(
        period=period, profile=profile, evaluator_role=role, lifecycle_status__in=['ACTIVE', 'PAUSED'],
    ).exists() or assignment_stage_review_pending(period, profile, role)


def period_recipients(period):
    """Read-only current eligibility; callers must lock and recheck before writes."""
    profiles = list(StudentResearchProfile.objects.select_related("student__student"))
    linked = {profile.student_id: profile for profile in profiles if profile.student_id}
    stages = period_stage_eligibility(period, linked)
    current_semester = active_semester()
    students = available_students(current_semester=current_semester).values("pk")
    recipients = {}
    if "SUPERVISOR" in period.evaluator_roles:
        appointments = SupervisorAppointment.objects.filter(
            status=SupervisorAppointment.Status.ACTIVE,
            student_id__in=students,
        ).select_related("student__user", "supervisor__lecturer")
        for appointment in appointments:
            student = appointment.student
            profile = linked.get(student.user_id)
            if (profile is None or not profile_in_scope(period, profile)
                    or not stages[student.pk].eligible or not student_is_workflow_eligible(student, current_semester=current_semester)
                    or not user_is_assignable_lecturer(appointment.supervisor)):
                continue
            recipient = Recipient(profile, student, appointment.supervisor, "SUPERVISOR")
            recipients[recipient.key] = recipient
    if "PANEL" in period.evaluator_roles:
        appointments = PanelAppointment.objects.filter(
            status=PanelAppointment.Status.ACTIVE, profile__student_id__in=students,
        ).select_related("profile__student__student", "panel_member__lecturer")
        for appointment in appointments:
            profile = appointment.profile
            student = profile_student(profile)
            if (not student or not student_is_workflow_eligible(student, current_semester=current_semester)
                    or student.pk not in stages or not stages[student.pk].eligible):
                continue
            if not profile_in_scope(period, profile) or not user_is_assignable_lecturer(appointment.panel_member):
                continue
            recipient = Recipient(profile, student, appointment.panel_member, "PANEL")
            recipients[recipient.key] = recipient
    return sorted(recipients.values(), key=lambda row: (row.profile.matric_no, row.role, row.evaluator.pk))


def _recipient_status_lookup(period):
    existing = {
        (profile_id, evaluator_id, role): lifecycle
        for profile_id, evaluator_id, role, lifecycle in EvaluationTask.objects.filter(
            period=period, lifecycle_status__in=['ACTIVE', 'PAUSED'],
        ).values_list('profile_id', 'evaluator_id', 'evaluator_role', 'lifecycle_status')
    }
    assigned_roles = {(profile_id, role) for profile_id, _, role in existing}
    from .stage_corrections import stage_review_pending
    assigned_roles.update((task.profile_id, task.evaluator_role) for task in
        EvaluationTask.objects.filter(period=period, lifecycle_audits__action='STAGE_REVIEW')
        .distinct().prefetch_related('lifecycle_audits') if stage_review_pending(task))
    completed_roles = set(submitted_assignments(period).values_list('profile_id', 'evaluator_role'))

    def task_status(row):
        if existing.get(row.key) == 'PAUSED':
            return 'PAUSED'
        if row.key in existing:
            return 'EXISTING'
        role_key = (row.profile.pk, row.role)
        if role_key in completed_roles:
            return 'ALREADY_SUBMITTED'
        if role_key in assigned_roles:
            return 'BLOCKED'
        return 'NEW'

    return task_status


def missing_task_count(period):
    task_status = _recipient_status_lookup(period)
    return sum(task_status(row) == 'NEW' for row in period_recipients(period))


def recipient_preview(period, *, recipients=None):
    if recipients is None:
        recipients = period_recipients(period)
    task_status = _recipient_status_lookup(period)
    rows = [{
        "studentId": row.student.pk if row.student else None,
        "matricNo": row.profile.matric_no,
        "studentName": row.profile.display_name,
        "programme": profile_programme(row.profile),
        "evaluatorId": row.evaluator.pk,
        "evaluatorName": row.evaluator.full_name,
        "evaluatorRole": row.role,
        "taskStatus": task_status(row),
    } for row in recipients]
    # Include eligible students without a research profile so the preview explains
    # why selecting their programme does not yet generate any evaluation tasks.
    profiles = list(StudentResearchProfile.objects.select_related("student__student"))
    candidates = {}
    for profile in profiles:
        student = profile_student(profile)
        if profile_in_scope(period, profile):
            key = ('student', student.pk) if student else ('profile', profile.pk)
            candidates[key] = (student, profile)
    for student in Student.objects.filter(status__in=[Student.Status.ACTIVE, Student.Status.DEFERRED]).select_related('user'):
        if programme_matches(period, student.programme):
            candidates.setdefault(('student', student.pk), (student, None))
    stages = period_stage_eligibility(period, [student.pk for student, _ in candidates.values() if student])
    current_semester = active_semester()
    available = set(available_students(current_semester=current_semester).filter(
        pk__in=stages).values_list('pk', flat=True))
    expected_students, exclusions, reason_counts = set(), [], {}
    for key, (student, profile) in candidates.items():
        reason = stages[student.pk].reason if student else 'STUDENT_NOT_LINKED'
        if not reason and (student.pk not in available or not student_is_workflow_eligible(
                student, current_semester=current_semester)):
            reason = 'STUDENT_INELIGIBLE'
        if reason:
            exclusions.append({
                'studentId': student.pk if student else None,
                'matricNo': student.matric_no if student else profile.matric_no,
                'studentName': student.user.full_name if student else profile.display_name,
                'programme': student.programme if student else profile.programme,
                'reason': reason,
            })
            reason_counts[reason] = reason_counts.get(reason, 0) + 1
        else:
            expected_students.add(key)
    missing, missing_assignments = {}, []
    for role in ("SUPERVISOR", "PANEL"):
        covered = {
            ("student", row.student.pk)
            for row in recipients if row.role == role
        }
        missing[role.lower()] = len(expected_students - covered) if role in period.evaluator_roles else 0
        if role in period.evaluator_roles:
            for key in sorted(expected_students - covered):
                student, profile = candidates[key]
                missing_assignments.append({
                    'studentId': student.pk, 'matricNo': student.matric_no,
                    'studentName': student.user.full_name, 'programme': student.programme,
                    'evaluatorRole': role if profile else None,
                    'reason': 'MISSING_RESEARCH_PROFILE' if profile is None else f'MISSING_{role}_APPOINTMENT',
                })
    return {
        "periodId": period.pk,
        "semesterId": period.academic_semester_id,
        "generatedAt": timezone.now().isoformat(),
        "recipients": rows,
        "totals": {
            "students": len({row.profile.pk for row in recipients}),
            "supervisor": sum(row.role == "SUPERVISOR" for row in recipients),
            "panel": sum(row.role == "PANEL" for row in recipients),
            "total": len(rows),
            "existing": sum(row["taskStatus"] in {"EXISTING", "PAUSED", "ALREADY_SUBMITTED"} for row in rows),
            "new": sum(row["taskStatus"] == "NEW" for row in rows),
        },
        "missingAppointments": missing,
        "missingAssignments": list({(row['studentId'], row['reason']): row for row in missing_assignments}.values()),
        "eligibility": {"expectedStudents": len(expected_students), "excludedStudents": len(exclusions), "reasonCounts": reason_counts},
        "exclusions": sorted(exclusions, key=lambda row: row['matricNo']),
        "configurationIssues": (["PERIOD_SEMESTER_NOT_CONFIGURED"] if not period.academic_semester_id else [])
            + (["PERIOD_STAGE_NOT_CONFIGURED"] if period.assessment not in {'P1', 'P2'} else []),
    }


def assignment_gaps(period, preview, covered):
    """Explain missing prerequisites without making excluded students recipients."""
    from accounts.project_stages import BREAK_AFTER_P1, NO_SEMESTER_ROW, NOT_ANSWERED

    uncertain = {row['studentId']: row for row in preview['exclusions']
                 if row['reason'] in {NO_SEMESTER_ROW, BREAK_AFTER_P1, NOT_ANSWERED}}
    appointments = {}
    if 'SUPERVISOR' in period.evaluator_roles:
        appointments.update({(pk, 'SUPERVISOR'): evaluator for pk, evaluator in SupervisorAppointment.objects.filter(
            status='ACTIVE').values_list('student_id', 'supervisor_id')})
    if 'PANEL' in period.evaluator_roles:
        appointments.update({(pk, 'PANEL'): evaluator for pk, evaluator in PanelAppointment.objects.filter(
            status='ACTIVE').values_list('profile__student_id', 'panel_member_id')})

    for row in preview['missingAssignments']:
        if row['reason'] == 'MISSING_RESEARCH_PROFILE':
            yield row, None
            continue
        role = row['evaluatorRole']
        key = row['studentId'], role
        if key not in covered:
            if key in appointments:
                row = {**row, 'reason': 'INELIGIBLE_EVALUATOR', 'evaluatorId': appointments[key]}
            yield row, role

    # Missing registration is ambiguous. Require a current official appointment
    # and an otherwise eligible student before asking Office to investigate.
    semester = active_semester()
    uncovered = appointments.keys() - covered
    for student in available_students(current_semester=semester).filter(pk__in=uncertain).order_by('pk'):
        if student_is_workflow_eligible(student, current_semester=semester):
            for role in period.evaluator_roles:
                if (student.pk, role) in uncovered:
                    yield uncertain[student.pk], role
