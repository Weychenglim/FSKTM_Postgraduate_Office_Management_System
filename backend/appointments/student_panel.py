"""Shared current-record selection for Panel responses."""

from .models import PanelAppointment, PanelRecommendation, SupervisorAppointment

NOT_ASSIGNED = "Not assigned"


def current_supervisors(profiles):
    """Who supervises each student now. A profile keeps its last supervisor after their appointment ends,
    and only a profile with no linked account has nothing else to go by."""
    profiles = list(profiles)
    appointments = SupervisorAppointment.objects.filter(
        status=SupervisorAppointment.Status.ACTIVE, student_id__in=[profile.student_id for profile in profiles if profile.student_id],
    ).select_related("supervisor__lecturer")
    active = {row.student_id: row.supervisor for row in appointments}
    return {
        profile.pk: active.get(profile.student_id) if profile.student_id else profile.supervisor
        for profile in profiles
    }


def current_supervisor_contacts(profiles):
    return {pk: (user.full_name, user.email) if user else (NOT_ASSIGNED, None)
            for pk, user in current_supervisors(profiles).items()}


def current_supervisor_names(profiles):
    return {pk: name for pk, (name, _) in current_supervisor_contacts(profiles).items()}


def current_student_panel_records(profile):
    """An active appointment remains public while its replacement is pending."""
    appointment = (
        PanelAppointment.objects.filter(
            profile=profile, status=PanelAppointment.Status.ACTIVE,
        )
        .select_related(
            "panel_member", "panel_member__lecturer", "supervisor",
            "recommendation", "recommendation__academic_semester",
        )
        .first()
    )
    if appointment:
        return appointment, None
    recommendation = (
        profile.panel_recommendations.filter(
            status__in=PanelRecommendation.PENDING_STATUSES,
        )
        .prefetch_related("workflow_events")
        .select_related("academic_semester")
        .order_by("-updated_at", "-id")
        .first()
    )
    return None, recommendation


def student_panel_timeline(profile):
    appointment, recommendation = current_student_panel_records(profile)
    if not appointment and not recommendation:
        return []
    return [{
        "id": "panel-current-status",
        "title": "Panel appointment",
        "date": appointment.appointment_date.isoformat() if appointment else None,
        "status": "CONFIRMED" if appointment else "FACULTY_PROCESSING",
    }]
