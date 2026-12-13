from django.db.models import Case, Exists, F, OuterRef, Value, When
from django.db.models.functions import Trim

from accounts.authorization import programme_coordinators
from accounts.models import Student

from .capacity_reassessment import KINDS
from .models import AppointmentWorkflowEvent, StudentResearchProfile, SupervisorAppointment
from .notifications import publish_workflow_notification


REQUEST_DETAILS = {
    "SUPERVISOR": ("Supervisor", "student__user_id", "proposed_supervisor_id", "SUPERVISOR_APPOINTMENTS", "SUPERVISOR_APPLICATION"),
    "CO_SUPERVISOR": ("Co-supervisor", "student__user_id", "candidate_id", "SUPERVISOR_APPOINTMENTS", "CO_SUPERVISOR_NOMINATION"),
    "PANEL": ("Panel", "profile__student_id", "recommended_member_id", "PANEL_APPOINTMENTS", "PANEL_RECOMMENDATION"),
}


def pending_requests(semester):
    for kind, (model, relation, statuses) in KINDS.items():
        yield kind, relation, model.objects.filter(
            academic_semester=semester, status__in=statuses
        ).order_by("pk")


def lock_expiry_scope(semester):
    """Match participant lifecycle's order before closure takes Marks locks."""
    student_ids = set()
    for kind, _, requests in pending_requests(semester):
        if kind == "PANEL":
            student_ids.update(requests.values_list("profile__student__student__pk", flat=True))
        else:
            student_ids.update(requests.values_list("student_id", flat=True))
    list(Student.objects.select_for_update(of=("self",)).filter(pk__in=student_ids).order_by("pk"))
    for _, _, requests in pending_requests(semester):
        list(requests.select_for_update(of=("self",)).values_list("pk", flat=True))


def expiry_preview(semester):
    rows = []
    for kind, _, requests in pending_requests(semester):
        label = REQUEST_DETAILS[kind][0]
        name_field, matric_field = (
            (StudentResearchProfile.display_name_expression("profile__"), "profile__matric_no")
            if kind == "PANEL" else ("student__user__full_name", "student__matric_no")
        )
        if kind == "SUPERVISOR":
            requests = requests.annotate(has_primary=Exists(SupervisorAppointment.objects.filter(
                student_id=OuterRef("student_id"), status=SupervisorAppointment.Status.ACTIVE,
            )))
            rows.extend(
                {"kind": label, "id": pk, "student": name, "matricNo": matric,
                 "status": status, "needsSupervisor": not has_primary}
                for pk, status, name, matric, has_primary in requests.values_list("pk", "status", name_field, matric_field, "has_primary")
            )
        else:
            rows.extend(
                {"kind": label, "id": pk, "student": name, "matricNo": matric, "status": status}
                for pk, status, name, matric in requests.values_list("pk", "status", name_field, matric_field)
            )
    return sorted(rows, key=lambda row: not row.get("needsSupervisor"))


def expire_semester_requests(semester, *, actor, closed_at):
    """Caller holds the semester lock and commits expiry with the transition."""
    reason = f"Expired because {semester.label} closed before final approval."
    coordinator_ids = {}
    for kind, relation, requests in pending_requests(semester):
        label, student_field, candidate_field, module, record_type = REQUEST_DETAILS[kind]
        extra_recipient_fields = {
            "SUPERVISOR": (), "CO_SUPERVISOR": ("nominator_id",), "PANEL": ("supervisor_id",),
        }[kind]
        programme_field = "student__programme"
        if kind == "PANEL":
            requests = requests.annotate(
                linked_programme=Case(
                    When(
                        profile__programme__trim__iexact=Trim(F("profile__student__student__programme")),
                        then=F("profile__student__student__programme"),
                    ),
                    default=Value(""),
                )
            )
            programme_field = "linked_programme"
        rows = list(requests.select_for_update(of=("self",)).values_list(
            "pk", "status", programme_field, student_field, candidate_field, *extra_recipient_fields,
        ))
        requests.filter(pk__in=[row[0] for row in rows]).update(status="EXPIRED", updated_at=closed_at)
        for pk, previous_status, programme, *involved_ids in rows:
            AppointmentWorkflowEvent.objects.create(
                **{f"{relation}_id": pk}, actor=actor, actor_role="SYSTEM",
                action="SEMESTER_EXPIRED", previous_status=previous_status,
                new_status="EXPIRED", reason=reason,
            )
            recipient_ids = set(involved_ids)
            if previous_status == "PENDING_COORDINATOR":
                if programme not in coordinator_ids:
                    coordinator_ids[programme] = set(programme_coordinators(programme).values_list("pk", flat=True))
                recipient_ids.update(coordinator_ids[programme])
            for recipient_id in recipient_ids - {None, actor.pk}:
                publish_workflow_notification(
                    recipient_id=recipient_id, actor=actor,
                    event_key=f"{kind.lower()}:{pk}:semester-expired",
                    title=f"{label} request expired", summary=reason, message=reason,
                    module_label=f"{label} Appointment", target_module=module,
                    record_type=record_type, record_id=pk,
                )
