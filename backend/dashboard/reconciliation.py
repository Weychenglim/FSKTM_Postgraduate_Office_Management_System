import hashlib
import json
from dataclasses import asdict, dataclass, field, replace

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from accounts.eligibility import user_can_finish_work, user_is_assignable_lecturer
from appointments.student_eligibility import available_students, student_is_workflow_eligible, profile_student_is_workflow_eligible
from accounts.authorization import coordinator_manages_programme, programme_coordinators
from accounts.db_errors import lost_race
from accounts.models import Coordinator, Lecturer, Panel, Student, Supervisor, User
from academics.capacity_services import (
    CapacityLifecycleConflict,
    create_capacity_plan,
    validate_published_capacity_ready,
)
from academics.capacity import CapacityConflict
from academics.services import current_effective_semester
from appointments.rp_rollover import completed_rp2_appointments
from appointments.capacity_reassessment import assert_request_capacity
from appointments.co_supervision import CoSupervisionConflict, assert_no_supporting_role
from appointments.panel_access import coordinator_can_decide_panel, has_current_nominator
from appointments.role_integrity import (
    AppointmentRoleConflict,
    assert_no_panel_role,
    assert_no_primary_role,
)
from academics.models import (
    AcademicSemester,
    LecturerAvailabilityWindow,
    SemesterCapacityPlan,
)
from appointments.models import (
    AppointmentWorkflowEvent,
    CoSupervisorAppointment,
    CoSupervisorNomination,
    PanelAppointment,
    PanelRecommendation,
    ResearchAmendment,
    StudentResearchProfile,
    SupervisorApplication,
    SupervisorAppointment,
)
from appointments.appointment_lifecycle import (
    AppointmentLifecycleConflict,
    activate_replacement,
)
from appointments.supervisor_handoff import (
    SupervisorApprovalConflict,
    _resolve_research_profile,
)
from marks.academic_review import record_decision, submitted_evidence, submitted_stage_evidence
from marks.models import EvaluationPeriod, EvaluationTask, MarkEntry
from marks.services import (
    MarksStateConflict,
    ensure_period_tasks,
    reconcile_evaluation_task,
)

from .models import SemesterTimeline, WorkflowReconciliationAudit


class ReconciliationError(Exception):
    pass


class ReconciliationConflict(ReconciliationError):
    pass


@dataclass
class ReconciliationIssue:
    issue_id: str
    module: str
    issue_type: str
    severity: str
    repairability: str
    title: str
    summary: str
    record_type: str
    record_id: str
    programme: str | None
    student_id: str | None
    current_state: dict
    suggestion: dict = field(default_factory=dict)
    dependencies: list[str] = field(default_factory=list)
    navigation: dict = field(default_factory=dict)

    @property
    def fingerprint(self):
        payload = {
            "issueId": self.issue_id,
            "studentId": self.student_id,
            "programme": self.programme,
            "currentState": self.current_state,
            "suggestion": self.suggestion,
        }
        encoded = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    def to_dict(self):
        values = asdict(self)
        navigation = values["navigation"] or {
            "targetModule": (
                "DASHBOARD"
                if values["module"] == "WORKFLOW_TRACKING"
                else values["module"]
            ),
            "recordType": values["record_type"],
            "recordId": values["record_id"],
        }
        return {
            "issueId": values["issue_id"],
            "module": values["module"],
            "issueType": values["issue_type"],
            "severity": values["severity"],
            "repairability": values["repairability"],
            "title": values["title"],
            "summary": values["summary"],
            "recordType": values["record_type"],
            "recordId": values["record_id"],
            "programme": values["programme"],
            "studentId": values["student_id"],
            "currentState": values["current_state"],
            "suggestion": values["suggestion"],
            "dependencies": values["dependencies"],
            "navigation": navigation,
            "fingerprint": self.fingerprint,
        }


def _issue_id(issue_type, record_type, record_id):
    return f"{issue_type}.{record_type}.{record_id}"


def _programme_issue_id(programme):
    return hashlib.sha256(_normalized(programme).encode("utf-8")).hexdigest()[:16]


def _normalized(value):
    return " ".join(str(value or "").casefold().split())


def _semester_payload(semester):
    return {
        "semesterId": semester.pk,
        "semesterCode": semester.code,
        "semesterLabel": semester.label,
    }


def _semester_candidates(*, label="", occurred_on=None, starts_at=None, ends_at=None):
    candidates = []
    normalized_label = _normalized(label)
    for semester in AcademicSemester.objects.all():
        label_matches = bool(normalized_label) and normalized_label in {
            _normalized(semester.label),
            _normalized(semester.code),
            _normalized(f"{semester.get_term_display()} {semester.academic_session}"),
        }
        date_matches = bool(
            occurred_on and semester.starts_on <= occurred_on <= semester.ends_on
        )
        range_matches = bool(
            starts_at
            and ends_at
            and semester.starts_on <= starts_at <= ends_at <= semester.ends_on
        )
        supplied_signals = [
            result
            for supplied, result in (
                (bool(normalized_label), label_matches),
                (occurred_on is not None, date_matches),
                (starts_at is not None and ends_at is not None, range_matches),
            )
            if supplied
        ]
        if supplied_signals and all(supplied_signals):
            candidates.append(semester)
    return candidates


def _semester_issue(
    record,
    *,
    module,
    record_type,
    programme,
    student_id,
    label="",
    occurred_on=None,
    starts_at=None,
    ends_at=None,
):
    candidates = _semester_candidates(
        label=label,
        occurred_on=occurred_on,
        starts_at=starts_at,
        ends_at=ends_at,
    )
    suggestion = _semester_payload(candidates[0]) if len(candidates) == 1 else {}
    repairability = "REPAIRABLE" if suggestion else "REVIEW_REQUIRED"
    return ReconciliationIssue(
        issue_id=_issue_id("SEMESTER_UNASSIGNED", record_type, record.pk),
        module=module,
        issue_type="SEMESTER_UNASSIGNED",
        severity="WARNING",
        repairability=repairability,
        title="Academic semester is unassigned",
        summary=f"{record_type.replace('_', ' ').title()} {record.pk} remains Legacy / Unassigned.",
        record_type=record_type,
        record_id=str(record.pk),
        programme=programme or None,
        student_id=student_id or None,
        current_state={
            "academicSemesterId": None,
            **({"recordStatus": record.status} if hasattr(record, "status") else {}),
            **({"isCurrentTimeline": record.is_active} if hasattr(record, "is_active") else {}),
            **({"profileId": record.profile_id} if hasattr(record, "profile_id") else {}),
            "recordedSemester": label or None,
            "occurredOn": occurred_on.isoformat() if occurred_on else None,
            "startsOn": starts_at.isoformat() if starts_at else None,
            "endsOn": ends_at.isoformat() if ends_at else None,
            "matchingSemesterCount": len(candidates),
        },
        suggestion=suggestion,
        dependencies=[] if suggestion else ["Select a non-conflicting semester."],
    )


def _capacity_issue(
    issue_type,
    record_type,
    record_id,
    *,
    title,
    summary,
    current_state,
    severity="WARNING",
    repairability="REVIEW_REQUIRED",
    suggestion=None,
    dependencies=None,
):
    return ReconciliationIssue(
        issue_id=_issue_id(issue_type, record_type, record_id),
        module="WORKFLOW_TRACKING",
        issue_type=issue_type,
        severity=severity,
        repairability=repairability,
        title=title,
        summary=summary,
        record_type=record_type,
        record_id=str(record_id),
        programme=None,
        student_id=None,
        current_state=current_state,
        suggestion=suggestion or {},
        dependencies=dependencies or [],
        navigation={
            "targetModule": "DASHBOARD",
            "recordType": record_type,
            "recordId": str(record_id),
        },
    )


def _capacity_reconciliation_issues():
    issues = []
    for semester in AcademicSemester.objects.filter(
        lifecycle_status__in=(
            AcademicSemester.Lifecycle.DRAFT,
            AcademicSemester.Lifecycle.ACTIVE,
        )
    ).order_by("starts_on", "pk"):
        plans = list(semester.capacity_plans.order_by("version", "pk"))
        published = [
            plan
            for plan in plans
            if plan.lifecycle_status == SemesterCapacityPlan.Lifecycle.PUBLISHED
        ]
        if plans and not published and semester.lifecycle_status == AcademicSemester.Lifecycle.ACTIVE:
            issues.append(_capacity_issue(
                "CAPACITY_PLAN_MISSING", "ACADEMIC_SEMESTER", semester.pk,
                title="Active semester has no published capacity plan",
                summary=f"{semester.label} has capacity history but no published limits.",
                severity="BLOCKING",
                current_state={**_semester_payload(semester), "lifecycleStatus": semester.lifecycle_status,
                               "capacityPlanIds": [plan.pk for plan in plans]},
            ))
        if not plans:
            prior = list(
                SemesterCapacityPlan.objects.filter(
                    lifecycle_status=SemesterCapacityPlan.Lifecycle.PUBLISHED,
                    academic_semester__ends_on__lt=semester.starts_on,
                )
                .select_related("academic_semester")
                .order_by("-academic_semester__ends_on", "-pk")
            )
            repairable = (
                semester.lifecycle_status == AcademicSemester.Lifecycle.DRAFT
                and len(prior) == 1
            )
            issues.append(
                _capacity_issue(
                    "CAPACITY_PLAN_MISSING",
                    "ACADEMIC_SEMESTER",
                    semester.pk,
                    title="Academic semester has no capacity plan",
                    summary=f"{semester.label} has no versioned Lecturer capacity policy.",
                    current_state={
                        **_semester_payload(semester),
                        "lifecycleStatus": semester.lifecycle_status,
                        "capacityPlanIds": [],
                    },
                    severity=(
                        "BLOCKING"
                        if semester.lifecycle_status
                        == AcademicSemester.Lifecycle.ACTIVE
                        else "WARNING"
                    ),
                    repairability="REPAIRABLE" if repairable else "REVIEW_REQUIRED",
                    suggestion=(
                        {
                            "action": "COPY_CAPACITY_PLAN",
                            "sourcePlanId": prior[0].pk,
                            "sourcePlanVersion": prior[0].version,
                            "sourceSemesterLabel": prior[0].academic_semester.label,
                        }
                        if repairable
                        else {}
                    ),
                    dependencies=(
                        []
                        if repairable
                        else ["Create and review a Draft capacity plan manually."]
                    ),
                )
            )
            continue
        if len(published) > 1:
            issues.append(
                _capacity_issue(
                    "CAPACITY_MULTIPLE_PUBLISHED",
                    "ACADEMIC_SEMESTER",
                    semester.pk,
                    title="Multiple capacity plans are published",
                    summary=f"{semester.label} has more than one Published capacity plan.",
                    current_state={**_semester_payload(semester), "publishedPlanIds": [plan.pk for plan in published]},
                    severity="BLOCKING",
                )
            )
        if len(published) == 1:
            errors = validate_published_capacity_ready(semester)
            if errors:
                issues.append(
                    _capacity_issue(
                        "CAPACITY_PLAN_INCOMPLETE",
                        "CAPACITY_PLAN",
                        published[0].pk,
                        title="Published capacity plan is incomplete",
                        summary=" ".join(errors),
                        current_state={
                            **_semester_payload(semester),
                            "capacityPlanId": published[0].pk,
                            "planVersion": published[0].version,
                            "readinessErrors": errors,
                        },
                        severity="BLOCKING",
                    )
                )

        for plan in plans:
            for entry in plan.entries.select_related("lecturer__user"):
                entry_context = {
                    **_semester_payload(semester),
                    "capacityPlanId": plan.pk,
                    "planVersion": plan.version,
                    "planStatus": plan.lifecycle_status,
                    "lecturerName": entry.lecturer.user.full_name,
                    "staffNo": entry.lecturer.staff_no,
                }
                supervisor_profile = Supervisor.objects.filter(
                    lecturer_id=entry.lecturer_id
                ).first()
                panel_profile = Panel.objects.filter(
                    lecturer_id=entry.lecturer_id
                ).first()
                has_supervisor = supervisor_profile is not None
                has_panel = panel_profile is not None
                mismatch = (
                    (has_supervisor and entry.supervisor_limit is None)
                    or (not has_supervisor and entry.supervisor_limit is not None)
                    or (has_panel and entry.panel_limit is None)
                    or (not has_panel and entry.panel_limit is not None)
                )
                if mismatch:
                    issues.append(
                        _capacity_issue(
                            "CAPACITY_ENTRY_ROLE_MISMATCH",
                            "CAPACITY_ENTRY",
                            entry.pk,
                            title="Capacity entry no longer matches Lecturer roles",
                            summary=f"{entry.lecturer.user.full_name} has role-alignment drift in plan {plan.pk}.",
                            current_state={
                                **entry_context,
                                "lecturerId": entry.lecturer.staff_no,
                                "hasSupervisorRole": has_supervisor,
                                "hasPanelRole": has_panel,
                                "supervisorLimit": entry.supervisor_limit,
                                "panelLimit": entry.panel_limit,
                            },
                        )
                    )

    windows = list(
        LecturerAvailabilityWindow.objects.filter(cancelled_at__isnull=True).select_related(
            "academic_semester", "lecturer__user"
        ).order_by(
            "academic_semester_id", "lecturer_id", "role", "starts_on", "pk"
        )
    )
    for index, window in enumerate(windows):
        overlap = next(
            (
                other
                for other in windows[index + 1 :]
                if other.academic_semester_id == window.academic_semester_id
                and other.lecturer_id == window.lecturer_id
                and other.role == window.role
                and other.starts_on <= window.ends_on
                and window.starts_on <= other.ends_on
            ),
            None,
        )
        if overlap is not None:
            issues.append(
                _capacity_issue(
                    "CAPACITY_AVAILABILITY_OVERLAP",
                    "LECTURER_AVAILABILITY",
                    window.pk,
                    title="Lecturer availability windows overlap",
                    summary="Two active same-role availability windows overlap.",
                    current_state={
                        **_semester_payload(window.academic_semester),
                        "lecturerName": window.lecturer.user.full_name,
                        "staffNo": window.lecturer.staff_no,
                        "role": window.role,
                        "startsOn": window.starts_on.isoformat(),
                        "endsOn": window.ends_on.isoformat(),
                        "otherStartsOn": overlap.starts_on.isoformat(),
                        "otherEndsOn": overlap.ends_on.isoformat(),
                        "windowIds": [window.pk, overlap.pk],
                    },
                    severity="BLOCKING",
                )
            )
    return issues


def _request_capacity_available(row):
    try:
        assert_request_capacity(row)
    except CapacityConflict:
        return False
    return True


def _handoff_review_blocker(row, approval_event, *, lock=False):
    panel = isinstance(row, PanelRecommendation)
    if not approval_event or not row.coordinator_decided_at:
        return "Ask a system administrator to verify the original Coordinator approval event and decision date."
    if not row.academic_semester_id:
        return "Verify the request’s academic semester. Review any semester-link finding for this same request."

    if panel:
        if not coordinator_can_decide_panel(approval_event.actor, row, lock=lock):
            return "Verify the linked student, research programme and original Coordinator assignment with Registry Management."
    elif not coordinator_manages_programme(approval_event.actor, row.student.programme, lock=lock):
        return "Ask Registry Management to verify the original approver’s Coordinator assignment for this programme."

    eligible_student = (
        profile_student_is_workflow_eligible(row.profile)
        if panel
        else student_is_workflow_eligible(row.student)
    )
    if not eligible_student:
        return "Ask Registry Management to verify the student’s account and current eligibility."
    if panel:
        if row.supervisor_id == row.recommended_member_id:
            return "Ask the Programme Coordinator to review the Panel recommendation because it names the student’s Supervisor."
        if not has_current_nominator(row):
            return "Review the student’s supervisory team. The nominating Supervisor has no matching active appointment."

    candidate = row.recommended_member if panel else row.proposed_supervisor
    try:
        if panel:
            assert_no_primary_role(profile=row.profile, candidate_id=candidate.pk)
        else:
            assert_no_panel_role(student=row.student, candidate_id=candidate.pk)
        assert_no_supporting_role(
            student_id=row.profile.student_id if panel else row.student_id,
            candidate_id=candidate.pk,
        )
    except (AppointmentRoleConflict, CoSupervisionConflict) as exc:
        return f"{exc} Review the student’s supervisory team before completing this approval."
    if not user_is_assignable_lecturer(candidate):
        return "Ask Registry Management to verify that the nominated lecturer is eligible for assignment."
    if lock:
        Lecturer.objects.select_for_update().get(pk=candidate.pk)
    if not _request_capacity_available(row):
        return "Review the nominated lecturer’s capacity and availability for the request’s semester in Lecturer capacity."

    if panel:
        if row.replaces_appointment_id and row.replaces_appointment.profile_id != row.profile_id:
            return "The predecessor belongs to another research profile. Refer the approval for review."
        if PanelAppointment.objects.filter(
            profile=row.profile, status=PanelAppointment.Status.ACTIVE
        ).exclude(pk=row.replaces_appointment_id).exists():
            return "Review the student’s active Panel appointment before creating another appointment."
    elif row.replaces_appointment_id and row.replaces_appointment.student_id != row.student_id:
        return "The predecessor belongs to another student. Refer the approval for review."
    elif SupervisorAppointment.objects.filter(
        student=row.student, status=SupervisorAppointment.Status.ACTIVE
    ).exclude(pk=row.replaces_appointment_id).exists():
        return "Review the student’s active Supervisor appointment before creating another appointment."
    return None


def detect_reconciliation_issues(*, include_accepted=False):
    from .co_supervision_tracking import co_supervisor_reconciliation_issues
    from .amendment_tracking import amendment_reconciliation_issues

    issues = _capacity_reconciliation_issues()
    issues.extend(co_supervisor_reconciliation_issues())
    issues.extend(amendment_reconciliation_issues())
    for coordinator in Coordinator.objects.select_related("lecturer__user").filter(
        programme_managed="", lecturer__user__is_active=True
    ):
        user = coordinator.lecturer.user
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "COORDINATOR_PROGRAMME_MISSING", "COORDINATOR", coordinator.pk
                ),
                module="WORKFLOW_TRACKING",
                issue_type="COORDINATOR_PROGRAMME_MISSING",
                severity="BLOCKING",
                repairability=(
                    "REPAIRABLE"
                    if user.role == User.Role.COORDINATOR
                    else "REVIEW_REQUIRED"
                ),
                title="Coordinator programme is missing",
                summary=f"{user.full_name} has no authoritative managed programme.",
                record_type="COORDINATOR",
                record_id=str(coordinator.pk),
                programme=None,
                student_id=None,
                current_state={
                    "userId": user.pk,
                    "role": user.role,
                    "programmeManaged": "",
                },
                suggestion={},
                dependencies=["Select a programme represented by persisted students."],
            )
        )

    for user in User.objects.filter(role=User.Role.COORDINATOR, is_active=True).select_related(
        "lecturer"
    ):
        lecturer = getattr(user, "lecturer", None)
        if lecturer and not Coordinator.objects.filter(lecturer=lecturer).exists():
            issues.append(
                ReconciliationIssue(
                    issue_id=_issue_id("COORDINATOR_PROFILE_MISSING", "USER", user.pk),
                    module="WORKFLOW_TRACKING",
                    issue_type="COORDINATOR_PROFILE_MISSING",
                    severity="BLOCKING",
                    repairability="REPAIRABLE",
                    title="Coordinator profile is missing",
                    summary=f"{user.full_name} has Coordinator access but no programme profile.",
                    record_type="USER",
                    record_id=str(user.pk),
                    programme=None,
                    student_id=None,
                    current_state={"userId": user.pk, "role": user.role},
                    dependencies=["Select a managed programme."],
                )
            )

    for coordinator in Coordinator.objects.select_related("lecturer__user").exclude(
        lecturer__user__role=User.Role.COORDINATOR
    ):
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "COORDINATOR_ROLE_MISMATCH", "COORDINATOR", coordinator.pk
                ),
                module="WORKFLOW_TRACKING",
                issue_type="COORDINATOR_ROLE_MISMATCH",
                severity="BLOCKING",
                repairability="REVIEW_REQUIRED",
                title="Coordinator profile and portal role do not match",
                summary=(
                    f"{coordinator.lecturer.user.full_name} has a Coordinator profile "
                    "without the Coordinator portal role."
                ),
                record_type="COORDINATOR",
                record_id=str(coordinator.pk),
                programme=coordinator.programme_managed or None,
                student_id=None,
                current_state={
                    "userId": coordinator.lecturer.user_id,
                    "role": coordinator.lecturer.user.role,
                    "programmeManaged": coordinator.programme_managed,
                },
                dependencies=[
                    "Review the account role through controlled administration."
                ],
            )
        )

    pending_programmes = set(
        SupervisorApplication.objects.filter(
            status=SupervisorApplication.Status.PENDING_COORDINATOR
        ).values_list("student__programme", flat=True)
    ) | set(
        PanelRecommendation.objects.filter(
            status=PanelRecommendation.Status.PENDING_COORDINATOR
        ).values_list("profile__programme", flat=True)
    ) | set(
        CoSupervisorNomination.objects.filter(
            status=CoSupervisorNomination.Status.PENDING_COORDINATOR
        ).values_list("student__programme", flat=True)
    )
    Research = ResearchAmendment.Status
    for statuses, field in (
        ((Research.PENDING_COORDINATOR, Research.PENDING_SOURCE_COORDINATOR), "source_programme"),
        ((Research.PENDING_DESTINATION_COORDINATOR,), "destination_programme"),
    ):
        pending_programmes |= set(
            ResearchAmendment.objects.filter(status__in=statuses).values_list(field, flat=True)
        )
    for programme in sorted(filter(None, pending_programmes)):
        if programme_coordinators(programme).exists():
            continue
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "PROGRAMME_COORDINATOR_UNAVAILABLE",
                    "PROGRAMME",
                    _programme_issue_id(programme),
                ),
                module="WORKFLOW_TRACKING",
                issue_type="PROGRAMME_COORDINATOR_UNAVAILABLE",
                severity="BLOCKING",
                repairability="REVIEW_REQUIRED",
                title="Pending approvals have no valid Programme Coordinator",
                summary=f"{programme} has pending workflow decisions but no valid Coordinator assignment.",
                record_type="PROGRAMME",
                record_id=_programme_issue_id(programme),
                programme=programme,
                student_id=None,
                current_state={"programme": programme, "hasValidCoordinator": False},
                dependencies=["Create or repair an eligible Coordinator assignment."],
            )
        )

    for application in SupervisorApplication.objects.filter(
        academic_semester__isnull=True
    ).select_related("student", "student__user"):
        issues.append(
            _semester_issue(
                application,
                module="SUPERVISOR_APPOINTMENTS",
                record_type="SUPERVISOR_APPLICATION",
                programme=application.student.programme,
                student_id=application.student.matric_no,
                occurred_on=timezone.localdate(application.submitted_at),
            )
        )
    for recommendation in PanelRecommendation.objects.filter(
        academic_semester__isnull=True
    ).select_related("profile"):
        occurred = recommendation.submitted_at or recommendation.created_at
        issues.append(
            _semester_issue(
                recommendation,
                module="PANEL_APPOINTMENTS",
                record_type="PANEL_RECOMMENDATION",
                programme=recommendation.profile.programme,
                student_id=recommendation.profile.matric_no,
                label=recommendation.profile.semester,
                occurred_on=timezone.localdate(occurred) if occurred else None,
            )
        )
    for timeline in SemesterTimeline.objects.filter(academic_semester__isnull=True):
        issues.append(
            _semester_issue(
                timeline,
                module="DASHBOARD",
                record_type="SEMESTER_TIMELINE",
                programme=None,
                student_id=None,
                label=f"{timeline.semester} {timeline.session}",
            )
        )
    for period in EvaluationPeriod.objects.filter(academic_semester__isnull=True):
        issues.append(
            _semester_issue(
                period,
                module="MARKS",
                record_type="EVALUATION_PERIOD",
                programme=None,
                student_id=None,
                label=period.semester,
                starts_at=timezone.localdate(period.opens_at) if period.opens_at else None,
                ends_at=timezone.localdate(period.closes_at) if period.closes_at else None,
            )
        )

    for profile in StudentResearchProfile.objects.filter(student__isnull=True):
        student = Student.objects.filter(matric_no__iexact=profile.matric_no).first()
        downstream_used = bool(
            profile.panel_recommendations.exists()
            or profile.panel_appointments.exists()
            or profile.evaluation_tasks.exists()
        )
        competing_profile = bool(
            student
            and StudentResearchProfile.objects.filter(student=student.user)
            .exclude(pk=profile.pk)
            .exists()
        )
        repairable = bool(student and not downstream_used and not competing_profile)
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "RESEARCH_PROFILE_UNLINKED", "RESEARCH_PROFILE", profile.pk
                ),
                module="SUPERVISOR_APPOINTMENTS",
                issue_type="RESEARCH_PROFILE_UNLINKED",
                severity="BLOCKING",
                repairability="REPAIRABLE" if repairable else "REVIEW_REQUIRED",
                title="Research profile is not linked to a Student account",
                summary=f"Research profile {profile.matric_no} has no linked user.",
                record_type="RESEARCH_PROFILE",
                record_id=str(profile.pk),
                programme=profile.programme,
                student_id=profile.matric_no,
                current_state={
                    "studentUserId": None,
                    "downstreamUsed": downstream_used,
                    "competingProfile": competing_profile,
                },
                suggestion={"studentUserId": student.user_id} if repairable else {},
                dependencies=(
                    []
                    if repairable
                    else ["Resolve profile ownership outside the portal."]
                ),
            )
        )

    for profile in StudentResearchProfile.objects.exclude(
        student__isnull=True
    ).select_related("student"):
        student = Student.objects.filter(user_id=profile.student_id).first()
        if student and _normalized(student.matric_no) == _normalized(profile.matric_no):
            continue
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "RESEARCH_PROFILE_IDENTITY_MISMATCH", "RESEARCH_PROFILE", profile.pk
                ),
                module="SUPERVISOR_APPOINTMENTS",
                issue_type="RESEARCH_PROFILE_IDENTITY_MISMATCH",
                severity="BLOCKING",
                repairability="REVIEW_REQUIRED",
                title="Research profile identity is inconsistent",
                summary=f"Research profile {profile.pk} does not match its linked Student matric identity.",
                record_type="RESEARCH_PROFILE",
                record_id=str(profile.pk),
                programme=profile.programme,
                student_id=profile.matric_no,
                current_state={
                    "profileMatricNo": profile.matric_no,
                    "studentMatricNo": student.matric_no if student else None,
                    "studentUserId": profile.student_id,
                },
                dependencies=["Resolve the conflicting identities outside the portal."],
            )
        )

    for profile in StudentResearchProfile.objects.all():
        active_appointments = list(
            SupervisorAppointment.objects.filter(
                student__matric_no__iexact=profile.matric_no,
                status=SupervisorAppointment.Status.ACTIVE,
            ).select_related("supervisor")[:2]
        )
        if len(active_appointments) != 1:
            continue
        authoritative = active_appointments[0]
        if profile.student_id is None or profile.student_id != authoritative.student_id:
            # Resolve ownership in the identity/unlinked finding before offering any sync.
            continue
        if profile.supervisor_id == authoritative.supervisor_id:
            continue
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "RESEARCH_PROFILE_SUPERVISOR_MISMATCH",
                    "RESEARCH_PROFILE",
                    profile.pk,
                ),
                module="SUPERVISOR_APPOINTMENTS",
                issue_type="RESEARCH_PROFILE_SUPERVISOR_MISMATCH",
                severity="BLOCKING",
                repairability="REPAIRABLE",
                title="Research profile Supervisor differs from active appointment",
                summary=f"{profile.matric_no} has one authoritative active Supervisor appointment.",
                record_type="RESEARCH_PROFILE",
                record_id=str(profile.pk),
                programme=profile.programme,
                student_id=profile.matric_no,
                current_state={
                    "studentUserId": profile.student_id,
                    "profileSupervisorId": profile.supervisor_id,
                    "activeAppointmentId": authoritative.pk,
                    "activeSupervisorId": authoritative.supervisor_id,
                },
                suggestion={
                    "action": "SYNC_PROFILE_SUPERVISOR",
                    "supervisorId": authoritative.supervisor_id,
                },
            )
        )

    for application in SupervisorApplication.objects.filter(
        status=SupervisorApplication.Status.APPROVED,
        appointment__isnull=True,
    ).select_related("student", "proposed_supervisor"):
        approval_event = (
            application.workflow_events.filter(action="COORDINATOR_APPROVE")
            .order_by("-created_at", "-id")
            .first()
        )
        blocker = _handoff_review_blocker(application, approval_event)
        repairable = blocker is None
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "SUPERVISOR_HANDOFF_INCOMPLETE",
                    "SUPERVISOR_APPLICATION",
                    application.pk,
                ),
                module="SUPERVISOR_APPOINTMENTS",
                issue_type="SUPERVISOR_HANDOFF_INCOMPLETE",
                severity="BLOCKING",
                repairability="REPAIRABLE" if repairable else "REVIEW_REQUIRED",
                title="Approved Supervisor workflow has no appointment",
                summary=f"Application {application.pk} is approved without a final appointment.",
                record_type="SUPERVISOR_APPLICATION",
                record_id=str(application.pk),
                programme=application.student.programme,
                student_id=application.student.matric_no,
                current_state={
                    "status": application.status,
                    "appointmentId": None,
                    "coordinatorDecisionAt": application.coordinator_decided_at,
                    "approvalEventId": approval_event.pk if approval_event else None,
                    "replacesId": application.replaces_appointment_id,
                    "candidateId": application.proposed_supervisor_id,
                },
                suggestion=(
                    {"action": "COMPLETE_SUPERVISOR_HANDOFF"} if repairable else {}
                ),
                dependencies=[blocker] if blocker else [],
            )
        )
    for recommendation in PanelRecommendation.objects.filter(
        status=PanelRecommendation.Status.APPROVED,
        panel_appointment__isnull=True,
    ).select_related("profile"):
        approval_event = (
            recommendation.workflow_events.filter(action="COORDINATOR_APPROVE")
            .order_by("-created_at", "-id")
            .first()
        )
        blocker = _handoff_review_blocker(recommendation, approval_event)
        repairable = blocker is None
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "PANEL_HANDOFF_INCOMPLETE",
                    "PANEL_RECOMMENDATION",
                    recommendation.pk,
                ),
                module="PANEL_APPOINTMENTS",
                issue_type="PANEL_HANDOFF_INCOMPLETE",
                severity="BLOCKING",
                repairability="REPAIRABLE" if repairable else "REVIEW_REQUIRED",
                title="Approved Panel workflow has no appointment",
                summary=f"Recommendation {recommendation.pk} is approved without a final appointment.",
                record_type="PANEL_RECOMMENDATION",
                record_id=str(recommendation.pk),
                programme=recommendation.profile.programme,
                student_id=recommendation.profile.matric_no,
                current_state={
                    "status": recommendation.status,
                    "appointmentId": None,
                    "coordinatorDecisionAt": recommendation.coordinator_decided_at,
                    "approvalEventId": approval_event.pk if approval_event else None,
                    "replacesId": recommendation.replaces_appointment_id,
                    "candidateId": recommendation.recommended_member_id,
                    "linkedStudentId": recommendation.profile.student_id,
                    "nominatorId": recommendation.supervisor_id,
                },
                suggestion={"action": "COMPLETE_PANEL_HANDOFF"} if repairable else {},
                dependencies=[blocker] if blocker else [],
            )
        )

    issues.extend(_detect_marks_issues())
    issues.extend(_detect_appointment_integrity_issues())
    issues.extend(_missed_rp2_releases())
    if include_accepted:
        return issues
    accepted = accepted_issue_audits(issues)
    return [issue for issue in issues if issue.issue_id not in accepted]


def _duplicate_marks_issues(submissions):
    duplicates = {ids[0]: ids for ids in submissions.values() if len(ids) > 1}
    records = {t.pk: t for t in EvaluationTask.objects.filter(
        pk__in=[pk for ids in duplicates.values() for pk in ids], mark_entry__status='SUBMITTED'
    ).select_related('profile', 'period', 'evaluator', 'mark_entry').prefetch_related('mark_entry__scores')}
    for first, ids in duplicates.items():
        if not all(pk in records for pk in ids):
            continue
        task = records[first]
        yield ReconciliationIssue(
            issue_id=_issue_id('MARKS_DUPLICATE_SUBMISSION', 'EVALUATION_TASK', task.pk),
            module='MARKS', issue_type='MARKS_DUPLICATE_SUBMISSION', severity='BLOCKING',
            repairability='REVIEW_REQUIRED', title='Conflicting final evaluations',
            summary=f'Multiple {task.get_evaluator_role_display()} submissions exist for {task.period.name}.',
            record_type='EVALUATION_TASK', record_id=str(task.pk), programme=task.profile.programme,
            student_id=task.profile.matric_no,
            current_state={'periodId': task.period_id, 'evaluationPeriod': task.period.name,
                           'evaluatorRole': task.evaluator_role, 'taskIds': ids, 'semesterId': task.period.academic_semester_id,
                           'submissions': [submitted_evidence(records[pk]) for pk in ids]},
        )


def _submitted_before_final_leave(task, student):
    """An exit from leave keeps that semester's leave row and earlier results."""
    if not student or student.status not in (
        Student.Status.WITHDRAWN, Student.Status.TERMINATED, Student.Status.DECEASED,
    ):
        return False
    semester = task.period.academic_semester
    submitted_at = task.mark_entry.submitted_at
    if not submitted_at or not semester:
        return False
    transitions = list(student.lifecycle_audits.order_by('-created_at', '-pk')[:2])
    if len(transitions) != 2:
        return False
    exit_event, leave = transitions
    return (
        exit_event.new_status == student.status.upper()
        and exit_event.previous_status == leave.new_status == 'DEFERRED'
        and submitted_at <= leave.created_at
        and semester.starts_on <= timezone.localdate(leave.created_at) <= semester.ends_on
    )


def _detect_marks_issues():
    from marks.completion_windows import task_due_at, task_eligible, task_window_active
    from marks.stage_eligibility import assignment_key, profile_stage_eligibility, submission_index
    from marks.targeting import (
        assignment_gaps, matching_appointment_ids, period_recipients, profile_in_scope,
        profile_student, recipient_preview,
    )

    submissions = submission_index()
    issues = list(_duplicate_marks_issues(submissions))
    tasks = EvaluationTask.objects.filter(
        lifecycle_status__in=[
            EvaluationTask.Lifecycle.ACTIVE,
            EvaluationTask.Lifecycle.PAUSED,
        ]
    ).select_related("profile__student__student", "evaluator__lecturer", "period__academic_semester", "mark_entry").prefetch_related("completion_windows__granted_by", 'lifecycle_audits')
    from marks.stage_corrections import stage_review_pending, stage_review_resolution

    # Include retired correction evidence too; never offer automatic regeneration.
    review_tasks = EvaluationTask.objects.filter(lifecycle_audits__action='STAGE_REVIEW').distinct().select_related(
        'profile__student__student', 'period__academic_semester', 'mark_entry', 'evaluator__lecturer').prefetch_related('lifecycle_audits')
    held_ids = set()
    for task in review_tasks:
        if not stage_review_pending(task):
            continue
        held_ids.add(task.pk)
        review = next(event for event in task.lifecycle_audits.all() if event.action == 'STAGE_REVIEW')
        resolution = stage_review_resolution(task)
        issues.append(ReconciliationIssue(
            issue_id=_issue_id('MARKS_STAGE_REVIEW', 'EVALUATION_TASK', task.pk),
            module='MARKS', issue_type='MARKS_STAGE_REVIEW', severity='BLOCKING',
            repairability='REPAIRABLE' if resolution else 'REVIEW_REQUIRED', title='Registration change needs Marks review',
            summary='Review the preserved assessment evidence. Registration changes do not decide academic validity.',
            record_type='EVALUATION_TASK', record_id=str(task.pk), programme=task.profile.programme,
            student_id=task.profile.matric_no,
            current_state={'lifecycleStatus': task.lifecycle_status, 'reviewAuditId': review.pk,
                'entryStatus': getattr(getattr(task, 'mark_entry', None), 'status', 'NOT_STARTED'),
                'stageCorrection': review.entry_snapshot.get('stageCorrection', {}),
                **submitted_stage_evidence(task, submissions.get(assignment_key(task)))},
            suggestion={'action': resolution} if resolution else {},
            navigation={'targetModule': 'MARKS', 'recordType': 'MARKS_TASK', 'recordId': str(task.pk)},
        ))
    current_appointments = matching_appointment_ids(tasks)
    available = set(available_students().filter(
        pk__in={task.profile.student_id for task in tasks}).values_list('pk', flat=True))
    for task in tasks:
        if task.pk in held_ids:
            continue
        student = profile_student(task.profile)
        student_status = student.status if student else None
        submitted = task.pk in submissions.get(assignment_key(task), ())
        deferred = student_status == Student.Status.DEFERRED
        if deferred and task.lifecycle_status == EvaluationTask.Lifecycle.PAUSED:
            continue
        if not submitted and student_status == Student.Status.ACTIVE and student.pk not in available:
            issues.append(ReconciliationIssue(
                issue_id=_issue_id('MARKS_TASK_INCONSISTENT', 'EVALUATION_TASK', task.pk),
                module='MARKS', issue_type='MARKS_TASK_INCONSISTENT', severity='BLOCKING',
                repairability='REVIEW_REQUIRED', title='Check student eligibility before marking',
                summary='This student is marked Active but is ineligible for marking. '
                        'Check account status, intake semester, completion, current registration and leave with Registry.',
                record_type='EVALUATION_TASK', record_id=str(task.pk), programme=task.profile.programme,
                student_id=task.profile.matric_no,
                current_state={'lifecycleStatus': task.lifecycle_status, 'registryReviewRequired': True},
                navigation={'targetModule': 'MARKS', 'recordType': 'MARKS_TASK', 'recordId': str(task.pk)},
            ))
            continue
        stage = profile_stage_eligibility(task.period, task.profile)
        if submitted and stage.reason == 'ON_LEAVE' and _submitted_before_final_leave(task, student):
            continue
        if not stage.eligible and not (deferred and stage.reason == 'ON_LEAVE'):
            issues.append(ReconciliationIssue(
                issue_id=_issue_id('MARKS_STAGE_REVIEW', 'EVALUATION_TASK', task.pk),
                module='MARKS', issue_type='MARKS_STAGE_REVIEW', severity='BLOCKING',
                repairability='REVIEW_REQUIRED', title='Evaluation task does not match registration',
                summary='Review the student registration and preserved assessment evidence.',
                record_type='EVALUATION_TASK', record_id=str(task.pk), programme=task.profile.programme,
                student_id=task.profile.matric_no,
                current_state={'lifecycleStatus': task.lifecycle_status,
                    'reason': stage.reason,
                    **submitted_stage_evidence(task, submissions.get(assignment_key(task)))},
            ))
            continue
        if submitted:
            continue
        appointment_valid = user_can_finish_work(task.evaluator) and task.pk in current_appointments
        period_valid = task.period.allows_assignment or bool(task_window_active(task))
        action = None
        reason = None
        review_required = False
        title = 'Evaluation task lifecycle is inconsistent'
        recovery_state = {}
        if assignment_key(task) in submissions:
            action = "RETIRE_MARKS_TASK"
            reason = "This role already has a submitted evaluation for this student and period."
        elif task.lifecycle_status == EvaluationTask.Lifecycle.ACTIVE:
            if deferred:
                action = "PAUSE_MARKS_TASK"
                reason = (
                    "The Student is deferred but the unfinished task remains active."
                )
            elif not student or not student_is_workflow_eligible(student):
                action = "RETIRE_MARKS_TASK"
                reason = "The Student is not eligible for an active evaluation task."
            elif not appointment_valid:
                action = "RETIRE_MARKS_TASK"
                reason = "The evaluator assignment has no eligible active appointment."
            elif not period_valid:
                semester = task.period.academic_semester
                if (task.period.effective_status == "CLOSED" and semester
                        and semester.lifecycle_status != AcademicSemester.Lifecycle.ARCHIVED):
                    review_required = True
                    entry_status = getattr(getattr(task, 'mark_entry', None), 'status', MarkEntry.Status.NOT_STARTED)
                    title = ('Evaluation period ended with an unsubmitted draft' if entry_status == MarkEntry.Status.DRAFT
                             else 'Evaluation period ended with an unfinished task')
                    reason = 'The evaluation period ended before the evaluator submitted the marks.'
                    can_grant = task_eligible(task)
                    if can_grant:
                        action = "RETIRE_MARKS_TASK"
                        review_required = False
                    due_at = task_due_at(task)
                    recovery_state = {
                        'closedWithUnfinishedWork': True,
                        'canGrantCompletionWindow': can_grant,
                        'entryStatus': entry_status,
                        'periodId': task.period_id,
                        'semesterId': semester.pk,
                        'evaluationPeriod': task.period.name,
                        'evaluator': task.evaluator.full_name,
                        'effectiveDeadline': due_at.isoformat() if due_at else None,
                    }
                    if not can_grant:
                        if semester.lifecycle_status not in (AcademicSemester.Lifecycle.ACTIVE, AcademicSemester.Lifecycle.CLOSED):
                            blocker = 'Extra time requires an active or closed academic semester. Review the semester linked to this evaluation period.'
                        elif task.period.opens_at and task.period.opens_at > timezone.now():
                            blocker = 'The evaluation period was closed before it opened. Review the dates in the evaluation period configuration.'
                        else:
                            blocker = 'This evaluator or student does not meet the current completion-window eligibility rules. Review the Marks record and verify the registration and appointment.'
                        recovery_state['completionWindowBlocker'] = blocker
                else:
                    action = "RETIRE_MARKS_TASK"
                    reason = "The evaluation period no longer accepts submissions."
        elif task.lifecycle_status == EvaluationTask.Lifecycle.PAUSED:
            if (
                student
                and student_is_workflow_eligible(student)
                and profile_in_scope(task.period, task.profile, task.evaluator_role)
                and appointment_valid
                and period_valid
            ):
                action = "RESUME_MARKS_TASK"
                reason = "The participant, appointment, evaluator, and period are eligible again."
            else:
                action = "RETIRE_MARKS_TASK"
                reason = "The paused task can no longer return to an eligible workflow."
        if action is None and not review_required:
            continue
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "MARKS_TASK_INCONSISTENT", "EVALUATION_TASK", task.pk
                ),
                module="MARKS",
                issue_type="MARKS_TASK_INCONSISTENT",
                severity="BLOCKING",
                repairability="REVIEW_REQUIRED" if review_required else "REPAIRABLE",
                title=title,
                summary=reason,
                record_type="EVALUATION_TASK",
                record_id=str(task.pk),
                programme=task.profile.programme,
                student_id=task.profile.matric_no,
                current_state={
                    "lifecycleStatus": task.lifecycle_status,
                    "studentStatus": student_status,
                    "periodStatus": task.period.effective_status,
                    "appointmentValid": appointment_valid,
                    "evaluatorId": task.evaluator_id,
                    "evaluatorRole": task.evaluator_role,
                    **recovery_state,
                },
                suggestion={"action": action} if action else {},
                navigation={
                    "targetModule": "MARKS",
                    "recordType": "MARKS_TASK",
                    "recordId": str(task.pk),
                },
            )
        )

    for period in EvaluationPeriod.objects.select_related("academic_semester").all():
        if not period.allows_assignment or period.assessment not in {'P1', 'P2'}:
            continue
        recipients = period_recipients(period)
        preview = recipient_preview(period, recipients=recipients)
        covered = set(period.tasks.filter(
            Q(lifecycle_status__in=['ACTIVE', 'PAUSED']) | Q(pk__in=held_ids)
            | Q(mark_entry__status=MarkEntry.Status.SUBMITTED)
        ).values_list('profile__student_id', 'evaluator_role'))
        for row, role in assignment_gaps(period, preview, covered):
            key = f"{period.pk}.{row['studentId']}.{role or 'PROFILE'}"
            issues.append(ReconciliationIssue(
                issue_id=_issue_id('MARKS_ASSIGNMENT_GAP', 'EVALUATION_PERIOD', key),
                module='MARKS', issue_type='MARKS_ASSIGNMENT_GAP', severity='BLOCKING',
                repairability='REVIEW_REQUIRED', title='Evaluation assignment needs review',
                summary=f"Check the registration and appointment evidence for {period.name}.",
                record_type='EVALUATION_PERIOD', record_id=str(period.pk),
                programme=row['programme'], student_id=row['matricNo'],
                current_state={'semesterId': period.academic_semester_id, 'periodId': period.pk,
                               'evaluationPeriod': period.name, 'evaluatorRole': role, 'reason': row['reason'],
                               'semesterLabel': period.academic_semester.label,
                               **({'evaluatorId': row['evaluatorId']} if row.get('evaluatorId') else {})},
            ))
        missing = {row.key for row in recipients if (row.student.pk, row.role) not in covered}
        if not missing:
            continue
        issues.append(
            ReconciliationIssue(
                issue_id=_issue_id(
                    "MARKS_TASKS_MISSING", "EVALUATION_PERIOD", period.pk
                ),
                module="MARKS",
                issue_type="MARKS_TASKS_MISSING",
                severity="BLOCKING",
                repairability="REPAIRABLE",
                title="Eligible evaluation tasks are missing",
                summary=f"Evaluation period {period.name} is missing {len(missing)} official task(s).",
                record_type="EVALUATION_PERIOD",
                record_id=str(period.pk),
                programme=None,
                student_id=None,
                current_state={
                    "semesterId": period.academic_semester_id,
                    "evaluationPeriod": period.name,
                    "periodStatus": period.effective_status,
                    "missingCount": len(missing),
                    "missingAssignments": sorted(
                        [list(item) for item in missing],
                        key=lambda item: tuple(map(str, item)),
                    ),
                },
                suggestion={"action": "GENERATE_MISSING_MARKS_TASKS"},
            )
        )
    return issues


def _missed_rp2_releases():
    semester = current_effective_semester()
    if not semester:
        return
    roles = {
        SupervisorAppointment: ("SUPERVISOR_APPOINTMENT", "Primary supervisor"),
        CoSupervisorAppointment: ("CO_SUPERVISOR_APPOINTMENT", "Supporting supervisor"),
        PanelAppointment: ("PANEL_APPOINTMENT", "Panel"),
    }
    for model, rows in completed_rp2_appointments(semester, review=True):
        record_type, role = roles[model]
        panel = model is PanelAppointment
        for row in rows.select_related("profile" if panel else "student"):
            student = row.profile if panel else row.student
            yield ReconciliationIssue(
                issue_id=_issue_id("RP2_APPOINTMENT_STILL_ACTIVE", record_type, row.pk),
                module="PANEL_APPOINTMENTS" if panel else "SUPERVISOR_APPOINTMENTS",
                issue_type="RP2_APPOINTMENT_STILL_ACTIVE", severity="BLOCKING",
                repairability="REVIEW_REQUIRED",
                title=f"{role} appointment still active after RP2",
                summary=f"Registry shows Completed in {semester.label}. This earlier appointment still counts towards workload.",
                record_type=record_type, record_id=str(row.pk),
                programme=student.programme, student_id=student.matric_no,
                current_state={"semesterId": semester.pk, "semesterLabel": semester.label,
                               "status": row.status, "role": role, "projectStage": "COMPLETED"},
            )


def _predecessor_closed(appointment):
    """Closed by this replacement, or already ended when the replacement was approved."""
    earlier = appointment.supersedes
    if earlier.status == earlier.Status.ACTIVE:
        return False
    return earlier.end_outcome == earlier.EndOutcome.REPLACED or (
        earlier.ended_at is not None
        and timezone.localdate(earlier.ended_at) <= appointment.appointment_date
    )


def _detect_appointment_integrity_issues():
    issues = []
    appointment_specs = (
        (
            SupervisorAppointment.objects.select_related("application", "student"),
            "SUPERVISOR_APPOINTMENT",
            "SUPERVISOR_APPOINTMENTS",
            "application",
            SupervisorApplication.Status.APPROVED,
        ),
        (
            PanelAppointment.objects.select_related("recommendation", "profile"),
            "PANEL_APPOINTMENT",
            "PANEL_APPOINTMENTS",
            "recommendation",
            PanelRecommendation.Status.APPROVED,
        ),
    )
    for (
        queryset,
        record_type,
        module,
        source_field,
        approved_status,
    ) in appointment_specs:
        for appointment in queryset:
            source = getattr(appointment, source_field)
            programme = (
                appointment.student.programme
                if record_type == "SUPERVISOR_APPOINTMENT"
                else appointment.profile.programme
            )
            student_id = (
                appointment.student.matric_no
                if record_type == "SUPERVISOR_APPOINTMENT"
                else appointment.profile.matric_no
            )
            problems = []
            if source.status != approved_status:
                problems.append("The source workflow is not approved.")
            if source.replaces_appointment_id != appointment.supersedes_id:
                problems.append(
                    "Replacement lineage differs between workflow and appointment."
                )
            if appointment.supersedes_id and not _predecessor_closed(appointment):
                problems.append("The superseded appointment is not closed as replaced.")
            if not problems:
                continue
            issues.append(
                ReconciliationIssue(
                    issue_id=_issue_id(
                        "APPOINTMENT_LINEAGE_INCONSISTENT", record_type, appointment.pk
                    ),
                    module=module,
                    issue_type="APPOINTMENT_LINEAGE_INCONSISTENT",
                    severity="BLOCKING",
                    repairability="REVIEW_REQUIRED",
                    title="Appointment source or replacement lineage is inconsistent",
                    summary=" ".join(problems),
                    record_type=record_type,
                    record_id=str(appointment.pk),
                    programme=programme,
                    student_id=student_id,
                    current_state={
                        "status": appointment.status,
                        "sourceStatus": source.status,
                        "supersedesId": appointment.supersedes_id,
                        "sourceReplacesAppointmentId": source.replaces_appointment_id,
                    },
                    dependencies=[
                        "Review the immutable workflow and appointment history."
                    ],
                    navigation=(
                        {"targetModule": module, "recordType": "SUPERVISOR_APPLICATION", "recordId": str(source.pk)}
                        if record_type == "SUPERVISOR_APPOINTMENT"
                        else {}
                    ),
                )
            )
    return issues


def assignment_follow_up(issue_id, issues):
    """After a prerequisite changes, offer only the matching student's next check."""
    parts = issue_id.split('.')
    if len(parts) != 5 or parts[:2] != ['MARKS_ASSIGNMENT_GAP', 'EVALUATION_PERIOD']:
        return None
    _, _, period, student, role = parts
    if not student.isascii() or not student.isdigit() or len(student) > 18:
        return None
    profile = StudentResearchProfile.objects.filter(student_id=int(student)).values_list('pk', flat=True).first()
    for item in issues:
        if item.record_id != period:
            continue
        if item.issue_type == 'MARKS_TASKS_MISSING' and any(
                pk == profile and role in (task_role, 'PROFILE')
                for pk, _, task_role in item.current_state['missingAssignments']):
            return {'issueId': item.issue_id, 'title': 'Review eligible tasks for this period'}
        if item.issue_type == 'MARKS_ASSIGNMENT_GAP' and item.issue_id.split('.')[3] == student:
            return {'issueId': item.issue_id, 'title': 'Review remaining assignment requirements'}
    return None


def get_reconciliation_issue(issue_id):
    return next(
        (
            issue
            for issue in detect_reconciliation_issues(include_accepted=True)
            if issue.issue_id == issue_id
        ),
        None,
    )


ACCEPT_INTENTIONAL = "ACCEPT_INTENTIONAL"
ACCEPTABLE_WARNING_TYPES = frozenset({"SEMESTER_UNASSIGNED", "CAPACITY_ENTRY_ROLE_MISMATCH"})


def can_accept_issue(issue):
    if issue.severity != "WARNING" or issue.repairability != "REVIEW_REQUIRED" or issue.issue_type not in ACCEPTABLE_WARNING_TYPES:
        return False
    if issue.issue_type == "CAPACITY_ENTRY_ROLE_MISMATCH":
        return True
    if issue.record_type == "SEMESTER_TIMELINE":
        return issue.current_state.get("isCurrentTimeline") is False
    if issue.record_type in {"SUPERVISOR_APPLICATION", "PANEL_RECOMMENDATION"}:
        return str(issue.current_state.get("recordStatus", "")).startswith(("REJECTED_", "CANCELLED_"))
    return False


def accepted_issue_audits(issues):
    """An acceptance applies only to the same eligible warning and exact evidence."""
    eligible = {(item.issue_type, item.record_type, item.record_id, item.fingerprint): item.issue_id
                for item in issues if can_accept_issue(item)}
    if not eligible:
        return {}
    audits = WorkflowReconciliationAudit.objects.filter(
        action=ACCEPT_INTENTIONAL, fingerprint__in=[key[3] for key in eligible],
    ).select_related("actor")
    return {eligible[key]: audit for audit in audits
            if (key := (audit.issue_type, audit.entity_type, audit.entity_id, audit.fingerprint)) in eligible}


def acceptance_payload(audit):
    return {"id": audit.pk, "actor": {"id": audit.actor_id, "name": audit.actor.full_name},
            "reason": audit.reason, "createdAt": audit.created_at.isoformat()}


@transaction.atomic
def accept_reconciliation_issue(*, issue_id, expected_fingerprint, reason, actor):
    from accounts.models import User

    if actor.role != User.Role.OFFICE_ADMIN:
        raise ReconciliationError("Only Office Staff/Admin can accept a warning.")
    if not reason.strip():
        raise ReconciliationError("A reason is required.")
    issue = get_reconciliation_issue(issue_id)
    if issue is None or issue.fingerprint != expected_fingerprint:
        raise ReconciliationConflict("The issue changed after preview. Refresh and review it again.")
    if not can_accept_issue(issue):
        raise ReconciliationConflict("This issue requires correction and cannot be accepted as intentional.")
    try:
        with transaction.atomic():
            audit = WorkflowReconciliationAudit.objects.create(
                issue_type=issue.issue_type, entity_type=issue.record_type, entity_id=issue.record_id,
                action=ACCEPT_INTENTIONAL, actor=actor, reason=reason.strip(), fingerprint=issue.fingerprint,
                before_values=issue.current_state, after_values=issue.current_state,
                affected_records={"issue": issue.to_dict()},
            )
    except IntegrityError as exc:
        if not lost_race(exc):
            raise
        raise ReconciliationConflict("This warning has already been accepted. Refresh the list.") from exc
    return {"accepted": True, "issueId": issue.issue_id, "acceptance": acceptance_payload(audit)}


def review_for_actor(issue, actor):
    from accounts.authorization import can_correct_marks

    if issue and (issue.issue_type == 'MARKS_DUPLICATE_SUBMISSION' or issue.current_state.get('submittedDecision')):
        if can_correct_marks(actor):
            return replace(issue, repairability='REPAIRABLE')
    return issue


def allowed_resolutions(issue):
    if issue.repairability != "REPAIRABLE":
        return []
    if issue.issue_type == 'MARKS_DUPLICATE_SUBMISSION':
        return [{'action': 'SELECT_OFFICIAL_MARK', 'taskId': row['taskId'],
                 'label': f"Keep MRK-{row['taskId']:05d} from {row['evaluator']} as the official result"}
                for row in issue.current_state['submissions']]
    if issue.issue_type == 'MARKS_STAGE_REVIEW' and issue.current_state.get('submittedDecision'):
        decision = issue.current_state['submittedDecision']
        return [{'action': decision, 'label': 'Confirm result for the verified registration'
                 if decision == 'CONFIRM_SUBMITTED_STAGE' else 'Set aside the mismatched result and preserve its scores'}]
    if issue.issue_type == "SEMESTER_UNASSIGNED" and issue.suggestion.get("semesterId"):
        return [
            {
                "action": "ASSIGN_SEMESTER",
                "label": "Assign verified academic semester",
                "semesterId": issue.suggestion["semesterId"],
            }
        ]
    if issue.issue_type == "CAPACITY_PLAN_MISSING" and issue.suggestion.get(
        "sourcePlanId"
    ):
        return [
            {
                "action": "COPY_CAPACITY_PLAN",
                "label": "Copy the verified prior Published capacity plan",
                "sourcePlanId": issue.suggestion["sourcePlanId"],
            }
        ]
    if issue.issue_type == "COORDINATOR_PROFILE_MISSING":
        return [
            {
                "action": "CREATE_COORDINATOR_PROFILE",
                "label": "Create Coordinator profile and assign programme",
                "requiresProgramme": True,
            }
        ]
    if issue.issue_type == "COORDINATOR_PROGRAMME_MISSING":
        return [
            {
                "action": "ASSIGN_COORDINATOR_PROGRAMME",
                "label": "Assign managed programme",
                "requiresProgramme": True,
            }
        ]
    if issue.issue_type == "RESEARCH_PROFILE_UNLINKED":
        return [
            {
                "action": "LINK_RESEARCH_PROFILE",
                "label": "Link exact matric-number Student account",
                "studentUserId": issue.suggestion.get("studentUserId"),
            }
        ]
    if issue.issue_type == "RESEARCH_PROFILE_SUPERVISOR_MISMATCH":
        return [
            {
                "action": "SYNC_PROFILE_SUPERVISOR",
                "label": "Use the sole active Supervisor appointment",
                "supervisorId": issue.suggestion.get("supervisorId"),
            }
        ]
    if issue.issue_type == "CO_SUPERVISOR_HANDOFF_MISSING":
        return [{"action": "COMPLETE_CO_SUPERVISOR_HANDOFF", "label": "Create the approved co-supervisor appointment"}]
    if issue.issue_type == "SUPERVISOR_HANDOFF_INCOMPLETE":
        return [
            {
                "action": "COMPLETE_SUPERVISOR_HANDOFF",
                "label": "Create the missing approved Supervisor appointment",
            }
        ]
    if issue.issue_type == "PANEL_HANDOFF_INCOMPLETE":
        return [
            {
                "action": "COMPLETE_PANEL_HANDOFF",
                "label": "Create the missing approved Panel appointment",
            }
        ]
    if issue.issue_type in ('MARKS_TASK_INCONSISTENT', 'MARKS_STAGE_REVIEW') and issue.suggestion.get("action"):
        return [
            {
                "action": issue.suggestion["action"],
                "label": ('Release retired history for normal task generation'
                    if issue.suggestion['action'] == 'RELEASE_STAGE_REVIEW'
                    else 'Retire this task' if issue.current_state.get('closedWithUnfinishedWork')
                    else issue.suggestion["action"].replace("_", " ").title()),
            }
        ]
    if issue.issue_type == "MARKS_TASKS_MISSING":
        return [
            {
                "action": "GENERATE_MISSING_MARKS_TASKS",
                "label": "Generate missing eligible evaluation tasks",
            }
        ]
    return []


SEMESTER_RECORD_MODELS = {
    "SUPERVISOR_APPLICATION": SupervisorApplication,
    "PANEL_RECOMMENDATION": PanelRecommendation,
    "SEMESTER_TIMELINE": SemesterTimeline,
    "EVALUATION_PERIOD": EvaluationPeriod,
}


def _revalidate_locked_issue(issue):
    current = get_reconciliation_issue(issue.issue_id)
    if current is None or current.fingerprint != issue.fingerprint:
        raise ReconciliationConflict(
            "The issue changed after preview. Refresh and review it again."
        )


def _apply_semester_assignment(issue, resolution):
    model = SEMESTER_RECORD_MODELS.get(issue.record_type)
    if model is None:
        raise ReconciliationError("This record type cannot receive a semester.")
    try:
        semester_id = int(resolution.get("semesterId"))
    except (TypeError, ValueError):
        raise ReconciliationError("A valid semesterId is required.") from None
    if semester_id != issue.suggestion.get("semesterId"):
        raise ReconciliationConflict(
            "The selected semester is not the current unambiguous suggestion."
        )
    semester = (
        AcademicSemester.objects.select_for_update(no_key=True).filter(pk=semester_id).first()
    )
    record = model.objects.select_for_update().filter(pk=issue.record_id).first()
    if record is None or semester is None:
        raise ReconciliationConflict(
            "The affected record or semester no longer exists."
        )
    if record.academic_semester_id is not None:
        raise ReconciliationConflict("The record already has an academic semester.")
    _revalidate_locked_issue(issue)
    before = {"academicSemesterId": None}
    record.academic_semester = semester
    record.save(update_fields=["academic_semester"])
    after = {
        "academicSemesterId": semester.pk,
        "semesterCode": semester.code,
        "semesterLabel": semester.label,
    }
    return (
        before,
        after,
        {
            "recordType": issue.record_type,
            "recordId": issue.record_id,
            "semesterId": semester.pk,
        },
    )


def _validated_programme(resolution):
    programme = str(resolution.get("programme") or "").strip()
    if not programme:
        raise ReconciliationError("A managed programme is required.")
    from accounts.staff_accounts import _lock_staff_accounts, programme_coordinator

    _lock_staff_accounts()
    if programme_coordinator(programme) is not None:
        raise ReconciliationConflict("An active Coordinator already manages this programme. Review Staff accounts.")
    canonical = (
        Student.objects.exclude(programme="")
        .filter(programme__iexact=programme)
        .values_list("programme", flat=True)
        .first()
    )
    if canonical is None:
        raise ReconciliationError(
            "The selected programme is not represented by a Student record."
        )
    return canonical


def _apply_coordinator_profile(issue, resolution):
    programme = _validated_programme(resolution)
    user = User.objects.select_for_update().filter(pk=issue.record_id).first()
    if user is None or user.role != User.Role.COORDINATOR:
        raise ReconciliationConflict(
            "The account is no longer an eligible Coordinator."
        )
    lecturer = Lecturer.objects.select_for_update().filter(user=user).first()
    if lecturer is None:
        raise ReconciliationConflict("The Coordinator account has no Lecturer profile.")
    if Coordinator.objects.filter(lecturer=lecturer).exists():
        raise ReconciliationConflict("The Coordinator profile already exists.")
    coordinator = Coordinator.objects.create(
        lecturer=lecturer,
        programme_managed=programme,
    )
    return (
        {"coordinatorProfileId": None, "programmeManaged": None},
        {"coordinatorProfileId": coordinator.pk, "programmeManaged": programme},
        {"userId": user.pk, "lecturerId": lecturer.pk, "coordinatorId": coordinator.pk},
    )


def _apply_coordinator_programme(issue, resolution):
    programme = _validated_programme(resolution)
    coordinator = (
        Coordinator.objects.select_for_update()
        .select_related("lecturer__user")
        .filter(pk=issue.record_id)
        .first()
    )
    if coordinator is None:
        raise ReconciliationConflict("The Coordinator profile no longer exists.")
    if coordinator.lecturer.user.role != User.Role.COORDINATOR:
        raise ReconciliationConflict(
            "The profile role mismatch requires manual review."
        )
    if coordinator.programme_managed.strip():
        raise ReconciliationConflict("The Coordinator already has a managed programme.")
    before = {"programmeManaged": coordinator.programme_managed}
    coordinator.programme_managed = programme
    coordinator.save(update_fields=["programme_managed"])
    return (
        before,
        {"programmeManaged": programme},
        {"coordinatorId": coordinator.pk, "userId": coordinator.lecturer.user_id},
    )


def _apply_research_profile_link(issue):
    profile = (
        StudentResearchProfile.objects.select_for_update()
        .filter(pk=issue.record_id)
        .first()
    )
    if profile is None or profile.student_id is not None:
        raise ReconciliationConflict("The research profile is no longer unassigned.")
    student = (
        Student.objects.select_for_update()
        .select_related("user")
        .filter(matric_no__iexact=profile.matric_no)
        .first()
    )
    if student is None:
        raise ReconciliationConflict("No exact matric-number Student account exists.")
    if (
        StudentResearchProfile.objects.filter(student=student.user)
        .exclude(pk=profile.pk)
        .exists()
    ):
        raise ReconciliationConflict(
            "A competing research profile exists for this Student."
        )
    if (
        profile.panel_recommendations.exists()
        or profile.panel_appointments.exists()
        or profile.evaluation_tasks.exists()
    ):
        raise ReconciliationConflict(
            "This profile has downstream history and cannot be relinked here."
        )
    profile.student = student.user
    profile.save(update_fields=["student", "updated_at"])
    return (
        {"studentUserId": None},
        {"studentUserId": student.user_id},
        {"researchProfileId": profile.pk, "studentUserId": student.user_id},
    )


def _apply_profile_supervisor_sync(issue):
    profile = (
        StudentResearchProfile.objects.select_for_update()
        .filter(pk=issue.record_id)
        .first()
    )
    if profile is None:
        raise ReconciliationConflict("The research profile no longer exists.")
    appointments = list(
        SupervisorAppointment.objects.select_for_update().filter(
            student__matric_no__iexact=profile.matric_no,
            status=SupervisorAppointment.Status.ACTIVE,
        )[:2]
    )
    if len(appointments) != 1:
        raise ReconciliationConflict(
            "There is no longer one authoritative active appointment."
        )
    appointment = appointments[0]
    if (profile.student_id != appointment.student_id or profile.student_id != issue.current_state['studentUserId']
            or appointment.pk != issue.current_state['activeAppointmentId']
            or profile.supervisor_id != issue.current_state['profileSupervisorId']):
        raise ReconciliationConflict("Profile ownership or the appointment changed. Review both records again.")
    if appointment.supervisor_id != issue.suggestion.get("supervisorId"):
        raise ReconciliationConflict(
            "The authoritative Supervisor changed after preview."
        )
    before = {"supervisorId": profile.supervisor_id}
    profile.supervisor_id = appointment.supervisor_id
    profile.save(update_fields=["supervisor", "updated_at"])
    return (
        before,
        {"supervisorId": appointment.supervisor_id},
        {
            "researchProfileId": profile.pk,
            "supervisorAppointmentId": appointment.pk,
            "supervisorId": appointment.supervisor_id,
        },
    )


def _approval_event_for(source):
    query = AppointmentWorkflowEvent.objects.select_for_update().filter(
        action="COORDINATOR_APPROVE"
    )
    if isinstance(source, SupervisorApplication):
        query = query.filter(supervisor_application=source)
    else:
        query = query.filter(panel_recommendation=source)
    return query.select_related("actor").order_by("-created_at", "-id").first()


def _apply_supervisor_handoff(issue, actor):
    from appointments.capacity_reassessment import lock_policy_semesters

    lock_policy_semesters()
    student_id = SupervisorApplication.objects.filter(pk=issue.record_id).values_list(
        "student_id", flat=True
    ).first()
    if student_id:
        Student.objects.select_for_update().filter(pk=student_id).first()
    application = (
        SupervisorApplication.objects.select_for_update(of=("self",))
        .select_related(
            "student", "student__user", "proposed_supervisor", "academic_semester"
        )
        .filter(pk=issue.record_id)
        .first()
    )
    if (
        application is None
        or application.status != SupervisorApplication.Status.APPROVED
    ):
        raise ReconciliationConflict("The Supervisor workflow is no longer approved.")
    if SupervisorAppointment.objects.filter(application=application).exists():
        raise ReconciliationConflict("The Supervisor appointment already exists.")
    approval_event = _approval_event_for(application)
    if application.student_id != student_id:
        raise ReconciliationConflict("The linked student changed. Review the application again.")
    blocker = _handoff_review_blocker(application, approval_event, lock=True)
    if blocker:
        raise ReconciliationConflict(blocker)
    from appointments.supervisor_replacement import ReplacementConflict, assert_current_predecessor
    _revalidate_locked_issue(issue)
    try:
        assert_current_predecessor(application)
        profile = _resolve_research_profile(application)
        appointment = activate_replacement(
            model=SupervisorAppointment,
            replacement_source=application,
            actor=actor,
            create_values={
                "application": application,
                "student": application.student,
                "supervisor": application.proposed_supervisor,
                "approved_by": approval_event.actor,
                "appointment_date": timezone.localtime(
                    application.coordinator_decided_at
                ).date(),
            },
        )
    except (SupervisorApprovalConflict, AppointmentLifecycleConflict, ReplacementConflict) as exc:
        raise ReconciliationConflict(str(exc)) from exc
    from appointments.capacity_closure import close_capacity_full_requests
    close_capacity_full_requests(supervisor=application.proposed_supervisor, actor=actor)
    return (
        {"appointmentId": None, "researchProfileId": None},
        {"appointmentId": appointment.pk, "researchProfileId": profile.pk},
        {
            "supervisorApplicationId": application.pk,
            "supervisorAppointmentId": appointment.pk,
            "researchProfileId": profile.pk,
            "approvedById": approval_event.actor_id,
        },
    )


def _apply_panel_handoff(issue, actor):
    from appointments.capacity_reassessment import lock_policy_semesters

    lock_policy_semesters()
    student_id = PanelRecommendation.objects.filter(pk=issue.record_id).values_list(
        "profile__student_id", flat=True
    ).first()
    if student_id:
        Student.objects.select_for_update().filter(pk=student_id).first()
    recommendation = (
        PanelRecommendation.objects.select_for_update(of=("self", "profile"))
        .select_related(
            "profile",
            "recommended_member",
            "supervisor",
            "academic_semester",
            "replaces_appointment",
        )
        .filter(pk=issue.record_id)
        .first()
    )
    if (
        recommendation is None
        or recommendation.status != PanelRecommendation.Status.APPROVED
    ):
        raise ReconciliationConflict("The Panel workflow is no longer approved.")
    if PanelAppointment.objects.filter(recommendation=recommendation).exists():
        raise ReconciliationConflict("The Panel appointment already exists.")
    approval_event = _approval_event_for(recommendation)
    if recommendation.profile.student_id != student_id:
        raise ReconciliationConflict("The linked student changed. Review the recommendation again.")
    blocker = _handoff_review_blocker(recommendation, approval_event, lock=True)
    if blocker:
        raise ReconciliationConflict(blocker)
    _revalidate_locked_issue(issue)
    try:
        appointment = activate_replacement(
            model=PanelAppointment,
            replacement_source=recommendation,
            actor=actor,
            create_values={
                "recommendation": recommendation,
                "profile": recommendation.profile,
                "supervisor": recommendation.supervisor,
                "panel_member": recommendation.recommended_member,
                "approved_by": approval_event.actor,
                "appointment_date": timezone.localtime(
                    recommendation.coordinator_decided_at
                ).date(),
            },
        )
    except AppointmentLifecycleConflict as exc:
        raise ReconciliationConflict(str(exc)) from exc
    from appointments.capacity_closure import close_capacity_full_panel_requests
    close_capacity_full_panel_requests(panel_member=recommendation.recommended_member, actor=actor)
    return (
        {"appointmentId": None},
        {"appointmentId": appointment.pk},
        {
            "panelRecommendationId": recommendation.pk,
            "panelAppointmentId": appointment.pk,
            "approvedById": approval_event.actor_id,
        },
    )


MARKS_RECONCILIATION_ACTIONS = {
    'RELEASE_STAGE_REVIEW': 'STAGE_RESOLVED',
    "PAUSE_MARKS_TASK": "PAUSED",
    "RESUME_MARKS_TASK": "RESUMED",
    "RETIRE_MARKS_TASK": "RETIRED",
}


def _apply_marks_task(issue, action, actor, reason):
    task = EvaluationTask.objects.filter(pk=issue.record_id).first()
    if task is None:
        raise ReconciliationConflict("The evaluation task no longer exists.")
    before = {"lifecycleStatus": task.lifecycle_status}
    try:
        task = reconcile_evaluation_task(
            task_id=task.pk,
            action=MARKS_RECONCILIATION_ACTIONS[action],
            actor=actor,
            reason=reason,
            expected_stage_review=issue.current_state.get('reviewAuditId'),
            retire_overdue=action == 'RETIRE_MARKS_TASK' and issue.current_state.get('closedWithUnfinishedWork', False),
        )
    except MarksStateConflict as exc:
        raise ReconciliationConflict(str(exc)) from exc
    return (
        before,
        {"lifecycleStatus": task.lifecycle_status},
        {"evaluationTaskId": task.pk},
    )


def _apply_missing_marks_tasks(issue, actor):
    period = EvaluationPeriod.objects.filter(pk=issue.record_id).first()
    if period is None:
        raise ReconciliationConflict("The evaluation period no longer exists.")
    before = {
        "activeTaskCount": period.tasks.filter(
            lifecycle_status=EvaluationTask.Lifecycle.ACTIVE
        ).count()
    }
    try:
        result = ensure_period_tasks(period, actor=actor)
    except MarksStateConflict as exc:
        raise ReconciliationConflict(str(exc)) from exc
    after = {"activeTaskCount": result["period_total"]}
    return before, after, {"evaluationPeriodId": period.pk, **result}


def _apply_capacity_plan_copy(issue, actor):
    semester = AcademicSemester.objects.select_for_update().get(pk=issue.record_id)
    if semester.lifecycle_status != AcademicSemester.Lifecycle.DRAFT:
        raise ReconciliationConflict(
            "Only a Draft semester can copy a missing capacity plan."
        )
    if semester.capacity_plans.exists():
        raise ReconciliationConflict(
            "The semester already has capacity policy history."
        )
    source_id = issue.suggestion.get("sourcePlanId")
    source = (
        SemesterCapacityPlan.objects.select_for_update()
        .filter(
            pk=source_id,
            lifecycle_status=SemesterCapacityPlan.Lifecycle.PUBLISHED,
        )
        .first()
    )
    if source is None:
        raise ReconciliationConflict(
            "The verified prior Published capacity plan is no longer available."
        )
    _revalidate_locked_issue(issue)
    before = {
        "semesterId": semester.pk,
        "capacityPlanIds": [],
        "sourcePlanId": source.pk,
    }
    try:
        copied = create_capacity_plan(
            semester=semester,
            actor=actor,
            copy_from=source,
        )
    except CapacityLifecycleConflict as exc:
        raise ReconciliationConflict(str(exc)) from exc
    after = {
        "semesterId": semester.pk,
        "capacityPlanIds": [copied.pk],
        "sourcePlanId": source.pk,
    }
    return (
        before,
        after,
        {
            "academicSemesterId": semester.pk,
            "capacityPlanId": copied.pk,
            "sourcePlanId": source.pk,
        },
    )


@transaction.atomic
def apply_reconciliation_issue(
    *, issue_id, expected_fingerprint, reason, resolution, actor
):
    issue = review_for_actor(get_reconciliation_issue(issue_id), actor)
    if issue is None:
        raise ReconciliationConflict("This issue has already been resolved or removed.")
    if issue.fingerprint != expected_fingerprint:
        raise ReconciliationConflict(
            "The issue changed after preview. Refresh and review it again."
        )
    if issue.repairability != "REPAIRABLE":
        if issue.issue_type in {"SUPERVISOR_HANDOFF_INCOMPLETE", "PANEL_HANDOFF_INCOMPLETE"} and issue.dependencies:
            raise ReconciliationConflict(issue.dependencies[0])
        raise ReconciliationConflict(
            "This issue requires manual review and cannot be repaired here."
        )

    action = str(resolution.get("action") or "").strip().upper()
    valid_actions = {item["action"] for item in allowed_resolutions(issue)}
    if action not in valid_actions:
        raise ReconciliationError(
            "The selected resolution is not valid for this issue."
        )

    # Write handlers lock their affected rows and recheck their prerequisites.
    if action in {'SELECT_OFFICIAL_MARK', 'CONFIRM_SUBMITTED_STAGE', 'SET_ASIDE_SUBMISSION'}:
        task_ids = issue.current_state.get('taskIds', [int(issue.record_id)])
        official_id = None
        if action == 'SELECT_OFFICIAL_MARK':
            official_id = resolution.get('taskId')
            if type(official_id) is not int or official_id not in task_ids:
                raise ReconciliationError("Choose one of the reviewed submissions.")
        elif action == 'CONFIRM_SUBMITTED_STAGE':
            official_id = int(issue.record_id)
        try:
            before, after, affected = record_decision(
                actor=actor, reason=reason, task_ids=task_ids, official_id=official_id,
                revalidate=lambda: _revalidate_locked_issue(issue))
        except MarksStateConflict as exc:
            raise ReconciliationConflict(str(exc)) from exc
    elif action == "ASSIGN_SEMESTER":
        before, after, affected = _apply_semester_assignment(issue, resolution)
    elif action == "CREATE_COORDINATOR_PROFILE":
        before, after, affected = _apply_coordinator_profile(issue, resolution)
    elif action == "ASSIGN_COORDINATOR_PROGRAMME":
        before, after, affected = _apply_coordinator_programme(issue, resolution)
    elif action == "LINK_RESEARCH_PROFILE":
        before, after, affected = _apply_research_profile_link(issue)
    elif action == "SYNC_PROFILE_SUPERVISOR":
        before, after, affected = _apply_profile_supervisor_sync(issue)
    elif action == "COMPLETE_CO_SUPERVISOR_HANDOFF":
        from appointments.co_supervision import CoSupervisionConflict, recover_supporting_handoff
        try:
            appointment = recover_supporting_handoff(issue.record_id, actor=actor, expected=issue.current_state)
        except CoSupervisionConflict as exc:
            raise ReconciliationConflict(str(exc)) from exc
        except IntegrityError as exc:
            if not lost_race(exc):
                raise
            raise ReconciliationConflict("The appointment changed. Review it again.") from exc
        before, after = {"appointmentId": None}, {"appointmentId": appointment.pk}
        affected = {"nominationId": appointment.nomination_id, "approvedById": appointment.approved_by_id}
    elif action == "COMPLETE_SUPERVISOR_HANDOFF":
        before, after, affected = _apply_supervisor_handoff(issue, actor)
    elif action == "COMPLETE_PANEL_HANDOFF":
        before, after, affected = _apply_panel_handoff(issue, actor)
    elif action in MARKS_RECONCILIATION_ACTIONS:
        before, after, affected = _apply_marks_task(issue, action, actor, reason)
    elif action == "GENERATE_MISSING_MARKS_TASKS":
        before, after, affected = _apply_missing_marks_tasks(issue, actor)
    elif action == "COPY_CAPACITY_PLAN":
        before, after, affected = _apply_capacity_plan_copy(issue, actor)
    else:
        raise ReconciliationError("The selected resolution is not supported.")

    WorkflowReconciliationAudit.objects.create(
        issue_type=issue.issue_type,
        entity_type=issue.record_type,
        entity_id=issue.record_id,
        action=action,
        actor=actor,
        reason=reason,
        fingerprint=expected_fingerprint,
        before_values=before,
        after_values=after,
        affected_records=affected,
    )
    remaining = detect_reconciliation_issues()
    follow_ups = [item for item in remaining if item.issue_id == issue.issue_id
                  or (issue.student_id and item.student_id == issue.student_id)
                  or (issue.module == 'MARKS' and item.issue_type == 'MARKS_TASKS_MISSING'
                      and item.record_id == str(issue.current_state.get('periodId')))]
    return {"resolved": not any(item.issue_id == issue.issue_id for item in remaining),
            "issueId": issue.issue_id, "action": action,
            "followUps": [{"issueId": item.issue_id, "title": item.title} for item in follow_ups]}


def filter_reconciliation_issues(issues, params):
    module = str(params.get("module") or "").strip().upper()
    severity = str(params.get("severity") or "").strip().upper()
    repairability = str(params.get("repairability") or "").strip().upper()
    programme = _normalized(params.get("programme"))
    search = _normalized(params.get("search"))
    filtered = []
    for issue in issues:
        if module and issue.module != module:
            continue
        if severity and issue.severity != severity:
            continue
        if repairability and issue.repairability != repairability:
            continue
        if programme and _normalized(issue.programme) != programme:
            continue
        haystack = _normalized(
            " ".join(
                filter(
                    None,
                    [
                        issue.title,
                        issue.summary,
                        issue.record_type,
                        issue.record_id,
                        issue.student_id,
                        issue.programme,
                        *[str(issue.current_state.get(key) or "") for key in (
                            "lecturerName", "staffNo", "semesterLabel", "semesterCode", "recordedSemester",
                        )],
                    ],
                )
            )
        )
        if search and search not in haystack:
            continue
        filtered.append(issue)
    # Prioritize blocking checks before paging so warnings cannot bury them.
    return sorted(filtered, key=lambda issue: (
        issue.severity != "BLOCKING",
        issue.repairability != "REPAIRABLE",
        issue.title.casefold(),
        issue.issue_id,
    ))
