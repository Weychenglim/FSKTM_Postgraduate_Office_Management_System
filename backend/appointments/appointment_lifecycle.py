from django.contrib.auth import get_user_model
from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError, transaction
from django.utils import timezone

from accounts.authorization import coordinator_manages_programme
from accounts.db_errors import lost_race
from .notifications import publish_workflow_notification
from .panel_access import coordinator_can_decide_panel

from .models import (
    AppointmentLifecycleEvent,
    AppointmentWorkflowEvent,
    PanelAppointment,
    PanelRecommendation,
    SupervisorAppointment,
)

User = get_user_model()


class AppointmentLifecycleConflict(Exception):
    pass


class AppointmentLifecycleForbidden(Exception):
    pass


def assert_can_manage_appointment(actor, appointment, *, lock=False):
    if actor.role == User.Role.OFFICE_ADMIN:
        return
    if (
        actor.role == User.Role.COORDINATOR
        and (
            coordinator_can_decide_panel(actor, appointment, lock=lock)
            if isinstance(appointment, PanelAppointment)
            else coordinator_manages_programme(actor, appointment.student.programme, lock=lock)
        )
    ):
        return
    raise AppointmentLifecycleForbidden(
        "This appointment is outside your lifecycle management scope."
    )


def _event(appointment, *, actor, action, previous_status, outcome="", reason=""):
    values = {
        "actor": actor,
        "actor_role": actor.role,
        "action": action,
        "previous_status": previous_status,
        "new_status": appointment.status,
        "outcome": outcome,
        "reason": reason,
    }
    if isinstance(appointment, SupervisorAppointment):
        values["supervisor_appointment"] = appointment
    else:
        values["panel_appointment"] = appointment
    return AppointmentLifecycleEvent.objects.create(**values)


def _tell_ended(appointment, *, actor):
    """Tell the lecturer, and the student too unless the next appointment has its own notice."""
    if isinstance(appointment, SupervisorAppointment):
        role, module, record = "Supervisor", "SUPERVISOR_APPOINTMENTS", "SUPERVISOR_APPOINTMENT"
        lecturer, student = appointment.supervisor, appointment.student.user
        name = student.full_name
    else:
        role, module, record = "Panel", "PANEL_APPOINTMENTS", "PANEL_APPOINTMENT"
        lecturer, student = appointment.panel_member, appointment.profile.student
        name = appointment.profile.display_name
    notices = [(lecturer, f"{name}: {appointment.get_end_outcome_display()}.")]
    if student is not None and appointment.end_outcome != appointment.EndOutcome.REPLACED:
        notices.append((student, f"{lecturer.full_name}'s {role.lower()} appointment has ended."))
    for recipient, summary in notices:
        publish_workflow_notification(
            recipient=recipient,
            actor=actor,
            event_key=f"{role.lower()}-appointment:{appointment.pk}:ended",
            title=f"{role} appointment ended",
            summary=summary,
            message=f"The record is in {role} Appointments.",
            module_label=f"{role} Appointment",
            target_module=module,
            record_type=record,
            record_id=appointment.pk,
        )


def tell_panel_cancelled(recommendation, *, actor, message):
    for recipient in (recommendation.recommended_member, recommendation.supervisor):
        publish_workflow_notification(
            recipient=recipient,
            actor=actor,
            event_key=f"panel:{recommendation.pk}:cancelled",
            title="Panel recommendation cancelled",
            summary=f"The recommendation for {recommendation.profile.display_name} was cancelled.",
            message=message,
            module_label="Panel Appointment",
            target_module="PANEL_APPOINTMENTS",
            record_type="PANEL_RECOMMENDATION",
            record_id=recommendation.pk,
        )


def _retire_marks(appointment, *, actor, reason, replacement_evaluator=None):
    from marks.services import retire_official_evaluation_tasks

    if isinstance(appointment, SupervisorAppointment):
        try:
            profile = appointment.student.user.research_profile
        except ObjectDoesNotExist:
            return []
        evaluator_role = "SUPERVISOR"
        evaluator = appointment.supervisor
    else:
        profile = appointment.profile
        evaluator_role = "PANEL"
        evaluator = appointment.panel_member
    return retire_official_evaluation_tasks(
        profile=profile,
        evaluator=evaluator,
        evaluator_role=evaluator_role,
        actor=actor,
        reason=reason,
        replacement_evaluator=replacement_evaluator,
    )


def _cancel_pending_panels(appointment, *, actor, replaced):
    pending = PanelRecommendation.objects.select_for_update(of=("self",)).filter(
        profile__student_id=appointment.student_id,
        supervisor_id=appointment.supervisor_id,
        status__in=PanelRecommendation.PENDING_STATUSES,
    )
    cause = "was replaced" if replaced else "ended"
    for recommendation in pending:
        previous = recommendation.status
        recommendation.status = PanelRecommendation.Status.CANCELLED_BY_SUPERVISOR
        recommendation.cancellation_reason = f"Automatically cancelled because the Supervisor appointment {cause}."
        recommendation.cancelled_at = timezone.now()
        recommendation.save(update_fields=["status", "cancellation_reason", "cancelled_at", "updated_at"])
        AppointmentWorkflowEvent.objects.create(
            actor=actor,
            actor_role=actor.role,
            action="SYSTEM_CANCEL_SUPERVISOR_REPLACED" if replaced else "SYSTEM_CANCEL_SUPERVISOR_ENDED",
            previous_status=previous,
            new_status=recommendation.status,
            reason=recommendation.cancellation_reason,
            panel_recommendation=recommendation,
        )
        tell_panel_cancelled(recommendation, actor=actor, message=recommendation.cancellation_reason)


def _end_locked(appointment, *, actor, outcome, reason, replacement_evaluator=None):
    if appointment.status != appointment.Status.ACTIVE:
        raise AppointmentLifecycleConflict("This appointment is no longer active.")
    previous_status = appointment.status
    appointment.status = appointment.Status.ENDED
    appointment.end_outcome = outcome
    appointment.end_reason = reason
    appointment.ended_at = timezone.now()
    appointment.ended_by = actor
    appointment.save(
        update_fields=[
            "status",
            "end_outcome",
            "end_reason",
            "ended_at",
            "ended_by",
            "updated_at",
        ]
    )
    _event(
        appointment,
        actor=actor,
        action=(
            AppointmentLifecycleEvent.Action.REPLACED
            if outcome == appointment.EndOutcome.REPLACED
            else AppointmentLifecycleEvent.Action.ENDED
        ),
        previous_status=previous_status,
        outcome=outcome,
        reason=reason,
    )
    _tell_ended(appointment, actor=actor)
    if isinstance(appointment, SupervisorAppointment):
        from .co_supervision import cancel_primary_pending
        from .research_amendments import cancel_pending_amendments

        _cancel_pending_panels(
            appointment, actor=actor, replaced=outcome == appointment.EndOutcome.REPLACED
        )
        cancel_pending_amendments(
            appointment.student_id, actor,
            "Automatically cancelled because the primary supervisor appointment ended.",
            research_only=True,
        )

        cancel_primary_pending(
            appointment,
            actor=actor,
            reason="Automatically cancelled because the originating primary supervisor appointment ended.",
        )
    _retire_marks(
        appointment,
        actor=actor,
        reason=reason,
        replacement_evaluator=replacement_evaluator,
    )
    return appointment


@transaction.atomic
def end_appointment(*, model, appointment_id, actor, outcome, reason):
    reason = str(reason or "").strip()
    if not reason:
        raise AppointmentLifecycleConflict("A lifecycle reason is required.")
    valid_outcomes = {
        model.EndOutcome.COMPLETED,
        model.EndOutcome.WITHDRAWN,
        model.EndOutcome.OTHER,
    }
    if outcome not in valid_outcomes:
        raise AppointmentLifecycleConflict(
            "Select Completed, Withdrawn, or Other for a direct closure."
        )
    from accounts.models import Student

    source = model.objects.get(pk=appointment_id)
    if model is PanelAppointment:
        assert_can_manage_appointment(actor, source)
    student_id = (
        source.student_id
        if model is SupervisorAppointment
        else source.profile.student_id
    )
    if student_id:
        Student.objects.select_for_update().get(pk=student_id)
    appointment = (
        model.objects.select_for_update()
        .select_related(
            "student__user" if model is SupervisorAppointment else "profile",
        )
        .get(pk=appointment_id)
    )
    if model is PanelAppointment and appointment.profile.student_id != student_id:
        raise AppointmentLifecycleConflict("The linked student changed. Review the latest appointment.")
    assert_can_manage_appointment(actor, appointment, lock=True)
    return _end_locked(
        appointment,
        actor=actor,
        outcome=outcome,
        reason=reason,
    )


def activate_replacement(
    *,
    model,
    replacement_source,
    actor,
    create_values,
):
    """End the referenced appointment and activate its successor atomically."""

    from academics.capacity import (
        CapacityConflict,
        CapacityRole,
        assert_capacity_allows_assignment,
    )
    from accounts.models import Lecturer
    from .capacity_reassessment import capacity_semester
    from .role_integrity import (
        AppointmentRoleConflict,
        assert_no_panel_role,
        assert_no_primary_role,
    )

    if model is SupervisorAppointment:
        capacity_user = replacement_source.proposed_supervisor
        capacity_role = CapacityRole.SUPERVISOR
        excluded_recommendation_id = None
    else:
        capacity_user = replacement_source.recommended_member
        capacity_role = CapacityRole.PANEL
        excluded_recommendation_id = replacement_source.pk
    Lecturer.objects.select_for_update().get(pk=capacity_user.pk)
    try:
        if model is SupervisorAppointment:
            assert_no_panel_role(
                student=replacement_source.student, candidate_id=capacity_user.pk
            )
        else:
            assert_no_primary_role(
                profile=replacement_source.profile, candidate_id=capacity_user.pk
            )
        assert_capacity_allows_assignment(
            user=capacity_user,
            semester=capacity_semester(replacement_source),
            role=capacity_role,
            exclude_panel_recommendation_id=excluded_recommendation_id,
        )
    except (CapacityConflict, AppointmentRoleConflict) as exc:
        raise AppointmentLifecycleConflict(str(exc)) from exc

    target_id = replacement_source.replaces_appointment_id
    target = None
    if target_id:
        target = model.objects.select_for_update().get(pk=target_id)
        if hasattr(target, "replacement_appointment"):
            raise AppointmentLifecycleConflict(
                "This appointment has already been superseded."
            )
        if target.status not in {model.Status.ACTIVE, model.Status.ENDED}:
            raise AppointmentLifecycleConflict(
                "The referenced appointment cannot be replaced."
            )
    active = model.objects.select_for_update().filter(status=model.Status.ACTIVE)
    if model is SupervisorAppointment:
        active = active.filter(student=replacement_source.student)
        replacement_evaluator = replacement_source.proposed_supervisor
    else:
        active = active.filter(profile=replacement_source.profile)
        replacement_evaluator = replacement_source.recommended_member
    active = active.first()
    if active and (target is None or active.pk != target.pk):
        raise AppointmentLifecycleConflict(
            "Another active appointment exists and was not selected for replacement."
        )
    if target and target.status == model.Status.ACTIVE:
        _end_locked(
            target,
            actor=actor,
            outcome=model.EndOutcome.REPLACED,
            reason=replacement_source.replacement_reason,
            replacement_evaluator=replacement_evaluator,
        )
    elif target and model is SupervisorAppointment:
        # Older direct closures could leave nominations pending.
        _cancel_pending_panels(target, actor=actor, replaced=True)
    try:
        appointment = model.objects.create(
            **create_values,
            supersedes=target,
        )
    except IntegrityError as exc:
        if not lost_race(exc):
            raise
        raise AppointmentLifecycleConflict(
            "A conflicting active appointment was created concurrently."
        ) from exc
    _event(
        appointment,
        actor=actor,
        action=AppointmentLifecycleEvent.Action.ACTIVATED,
        previous_status="",
    )
    if target and target.status == model.Status.ENDED:
        from marks.services import ensure_replacement_evaluation_tasks

        ensure_replacement_evaluation_tasks(
            old_appointment=target,
            replacement_appointment=appointment,
            actor=actor,
            reason=replacement_source.replacement_reason,
        )
    return appointment
