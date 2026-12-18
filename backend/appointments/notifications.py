from announcements.models import Notification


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
    """Create one idempotent in-app workflow notification."""

    recipient_id = recipient.pk if recipient is not None else recipient_id
    if recipient_id is None or recipient_id == actor.pk:
        return None
    notification, _ = Notification.objects.get_or_create(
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
    return notification
