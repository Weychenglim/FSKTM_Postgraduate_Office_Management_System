"""Tells a student when the office changes their academic status.

Listens for new rows in the status history (``ParticipantLifecycleAudit``), so
the status service itself is not changed and every route that changes a status
gives the same notice.
"""
from django.db.models.signals import post_save
from django.dispatch import receiver

from announcements.emails import email_notice
from announcements.models import Notification
from announcements.wording import sentence

from .models import ParticipantLifecycleAudit

NOTICES = {
    "GRADUATED": (
        "You have graduated",
        "You can still sign in to see your records and letters. For a new letter, contact the PG office.",
    ),
    "DEFERRED": (
        "You are on semester leave",
        "You cannot upload files or ask for letters while on leave. Contact the PG office with any questions.",
    ),
    "ACTIVE": (
        "You are Active again",
        "You can upload files and ask for letters again.",
    ),
    "WITHDRAWN": (
        "You are now Withdrawn",
        "You can still sign in to see your records. Contact the PG office with any questions.",
    ),
    "TERMINATED": (
        "Your candidature has ended",
        "You can still sign in to see your records. Contact the PG office about appeals.",
    ),
}
CORRECTED_NOTICE = (
    "Your graduation record was corrected",
    "You can upload files and ask for letters again.",
)
STATUS_WORDS = {"DEFERRED": "On semester leave"}


def send_status_notice(audit):
    corrected = audit.affected_records.get("correction") and audit.new_status == "ACTIVE"
    notice = CORRECTED_NOTICE if corrected else NOTICES.get(audit.new_status)
    user = audit.student.user
    if notice is None or not user.is_active:
        return
    title, advice = notice
    words = STATUS_WORDS.get(audit.new_status, audit.new_status.capitalize())
    reason = "" if audit.affected_records.get("privateReason") else f"Reason: {sentence(audit.reason)} "
    message = f"The PG office changed your status to {words}. {reason}{advice}"
    Notification.objects.create(
        recipient=user,
        event_key=f"registry:student-status:{audit.pk}",
        title=title,
        service="Postgraduate Office",
        summary=f"Your status is now {words}.",
        message=message,
        is_announcement=False,
        module_label="Student Registry",
        target_module="DASHBOARD",
        record_type="STUDENT_STATUS",
        record_id=str(audit.student_id),
    )
    email_notice([user], title, message, "/dashboard")


@receiver(post_save, sender=ParticipantLifecycleAudit, dispatch_uid="registry_student_status_notices")
def student_status_changed(sender, instance, created, raw=False, **kwargs):
    if created and not raw and instance.student_id:
        send_status_notice(instance)
