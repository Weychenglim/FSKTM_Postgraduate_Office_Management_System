from announcements.emails import email_notice
from announcements.models import Notification

PAGES = {
    "SUPERVISOR_APPLICATION": "/supervisor-appointments/{}",
    "SUPERVISOR_APPOINTMENT": "/supervisor-appointments/ended/{}",
    "RESEARCH_AMENDMENT": "/supervisor-appointments/research-changes/{}",
    "PANEL_RECOMMENDATION": "/panel-appointments/recommendations/{}",
    "PANEL_APPOINTMENT": "/panel-appointments/ended/{}",
}


def publish_workflow_notification(
    *,
    recipient=None,
    recipient_id=None,
    actor,
    event_key,
    title,
    summary,
    message,
    module_label,
    target_module,
    record_type,
    record_id,
    priority=Notification.Priority.NORMAL,
):
    """Create one idempotent workflow notification and its email copy."""

    recipient_id = recipient.pk if recipient is not None else recipient_id
    if recipient_id is None or recipient_id == actor.pk:
        return None
    notification, created = Notification.objects.get_or_create(
        recipient_id=recipient_id,
        event_key=event_key,
        defaults={
            "title": title[:255],
            "service": "Postgraduate Office",
            "summary": summary[:255],
            "message": message,
            "priority": priority,
            "is_announcement": False,
            "reference": f"{record_type}-{record_id}",
            "module_label": module_label,
            "target_module": target_module,
            "record_type": record_type,
            "record_id": str(record_id),
        },
    )
    if created:
        page = PAGES.get(record_type)
        # Supervisors can no longer open a research change once it is cancelled.
        if page is None or (record_type == "RESEARCH_AMENDMENT" and event_key.endswith("cancel")):
            page = "/panel-appointments" if target_module == "PANEL_APPOINTMENTS" else "/supervisor-appointments"
        email_notice(
            [recipient or notification.recipient],
            title,
            message if message == summary else f"{summary}\n\n{message}",
            page.format(record_id),
        )
    return notification
