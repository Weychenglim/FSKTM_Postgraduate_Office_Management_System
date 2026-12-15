"""Finish an audited return from leave when Registry restores account access."""
from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from accounts.models import Student, User
from appointments.models import StudentResearchProfile

from .services import resume_student_evaluation_tasks


@receiver(pre_save, sender=User, dispatch_uid="marks_detect_account_restoration")
def detect_restoration(sender, instance, raw, update_fields, **kwargs):
    instance._marks_restoring_access = (
        not raw and not instance._state.adding
        and (update_fields is None or "is_active" in update_fields)
        and instance.role == User.Role.STUDENT and instance.is_active
        and sender.objects.filter(pk=instance.pk, is_active=False).exists()
    )


@receiver(post_save, sender=User, dispatch_uid="marks_finish_return_from_leave")
def finish_return_from_leave(sender, instance, **kwargs):
    if not instance.__dict__.pop("_marks_restoring_access", False):
        return
    with transaction.atomic():
        student = Student.objects.select_for_update().filter(pk=instance.pk, status=Student.Status.ACTIVE).first()
        if not student:
            return
        transitions = list(student.lifecycle_audits.select_related("actor")[:2])
        if len(transitions) != 2:
            return
        returned, leave = transitions
        if not (returned.new_status == "ACTIVE" and returned.previous_status == leave.new_status == "DEFERRED"):
            return
        task_ids = leave.affected_records.get("pausedMarksTasks", [])
        if not task_ids:
            return
        profile = StudentResearchProfile.objects.filter(student_id=student.pk).first()
        if profile:
            # The return decision authorises the deferred resume. Its actor
            # need not be the person who later enabled the account.
            resume_student_evaluation_tasks(
                profile=profile, actor=returned.actor, leave_task_ids=task_ids,
                reason=f"Automatic resume after account restoration under return decision {returned.pk}.",
            )
