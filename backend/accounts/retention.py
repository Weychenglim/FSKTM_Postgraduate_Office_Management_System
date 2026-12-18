"""Who has reached the end of the period their data is kept for, and removing it.

Removal keeps the academic record (semesters, appointments, marks) and takes away
everything that says who the student was. Destroying public records needs written
consent under the National Archives Act 2003 (s.25), so the office removes data
itself and records the approval reference each time.
"""
import json
import logging
import os
import re

from django.apps import apps
from django.contrib.auth.hashers import make_password
from django.core.files.storage import default_storage
from django.db import models, transaction
from django.db.models import Q, TextField
from django.db.models.functions import Cast
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import RetentionRemoval, Student, StudentRegistry, User
from .participant_lifecycle import STUDIES_ENDED
from .registry_views import _avatar_bg, _initials, _require_office_admin
from .semester_rules import intake_label
from .session_tokens import blacklist_user_refresh_tokens

ENDED = (Student.Status.GRADUATED, *STUDIES_ENDED)
REMOVED_NAME = "Removed student"
NOT_SEARCHED = {
    "accounts.user",
    "accounts.student",
    "accounts.studentregistry",
    "accounts.retentionremoval",
    "auth.group",
    "auth.permission",
    "contenttypes.contenttype",
    "sessions.session",
    "token_blacklist.blacklistedtoken",
    "token_blacklist.outstandingtoken",
}
TEXT_FIELDS = (models.CharField, models.TextField, models.JSONField)
logger = logging.getLogger(__name__)


def retention_years():
    return int(os.environ.get("STUDENT_RETENTION_YEARS", "8"))


def ended_on(student):
    """The day their studies ended: graduated, withdrawn, terminated or passed away."""
    return timezone.localdate(student.status_changed_at) if student.status_changed_at else None


def _years_after(day, years):
    try:
        return day.replace(year=day.year + years)
    except ValueError:
        return day.replace(year=day.year + years, day=28)


def _ended_students():
    return (
        Student.objects.filter(status__in=ENDED, data_removed_on__isnull=True)
        .select_related("user")
        .order_by("user__full_name")
    )


def due_for_removal(*, today=None, years=None):
    """(students past the period, how many reach it within a year)."""
    today = today or timezone.localdate()
    years = retention_years() if years is None else years
    due, soon = [], 0
    for student in _ended_students():
        ended = ended_on(student)
        if ended is None:
            continue
        expires = _years_after(ended, years)
        if expires <= today:
            due.append((student, ended, expires))
        elif expires <= _years_after(today, 1):
            soon += 1
    return due, soon


def _is_due(student):
    ended = ended_on(student)
    return student.status in ENDED and ended is not None and _years_after(ended, retention_years()) <= timezone.localdate()


def missing_end_dates():
    return sum(1 for student in _ended_students() if ended_on(student) is None)


def removed_matric(student):
    return f"REMOVED-{student.pk}"


def removed_email(student):
    return f"removed-{student.pk}@removed.invalid"


def _pattern(value):
    words = value.split()
    return re.compile(r"(?<!\w)" + r"\s+".join(re.escape(word) for word in words) + r"(?!\w)", re.IGNORECASE)


def _swap(value, swaps):
    if isinstance(value, str):
        for pattern, replacement in swaps:
            value = pattern.sub(lambda found: replacement.upper() if found.group(0).isupper() else replacement, value)
        return value
    if isinstance(value, list):
        return [_swap(item, swaps) for item in value]
    if isinstance(value, dict):
        return {_swap(key, swaps): _swap(item, swaps) for key, item in value.items()}
    return value


def _as_text(value):
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)


def _mentions(lookups, values):
    query = Q()
    for lookup in lookups:
        for value in values:
            query |= Q(**{f"{lookup}__icontains": value})
    return query


def _name_is_unique(user):
    name = " ".join(user.full_name.split())
    if len(name) < 6 or " " not in name:
        return False
    pattern = _pattern(name)
    return not any(pattern.search(other) for other in User.objects.exclude(pk=user.pk).values_list("full_name", flat=True))


def _replace_everywhere(student, user, keys, name):
    """Swap the student's details in every saved text and snapshot.

    Matric, email, phone, IC and passport are swapped wherever they appear. A name
    shared with someone else is swapped only in rows that belong to this student or
    also carry one of their other details.
    """
    profile_model = apps.get_model("appointments", "StudentResearchProfile")
    profiles = set(profile_model._base_manager.filter(student=user).values_list("pk", flat=True))
    key_swaps = [(_pattern(value), replacement) for value, replacement in keys]
    name_swap = [(_pattern(name), REMOVED_NAME)] if name else []
    everywhere = bool(name) and _name_is_unique(user)

    for model in apps.get_models():
        meta = model._meta
        if meta.proxy or not meta.managed or meta.label_lower in NOT_SEARCHED:
            continue
        fields = [field for field in meta.concrete_fields if isinstance(field, TEXT_FIELDS) and not field.primary_key]
        if not fields:
            continue
        links = [
            (field.attname, profiles if field.related_model is profile_model else {user.pk})
            for field in meta.concrete_fields
            if field.is_relation and field.related_model in (Student, User, profile_model)
        ]
        casts, lookups = {}, []
        for field in fields:
            if isinstance(field, models.JSONField):
                alias = f"retention_{field.attname}"
                casts[alias] = Cast(field.attname, output_field=TextField())
                lookups.append(alias)
            else:
                lookups.append(field.attname)

        query = _mentions(lookups, [value for value, _ in keys])
        if name:
            linked = Q()
            for attname, allowed in links:
                linked |= Q(**{f"{attname}__in": allowed})
            if everywhere:
                query |= _mentions(lookups, [name])
            elif links:
                query |= _mentions(lookups, [name]) & linked
        if not query:
            continue

        pk_name = meta.pk.attname
        wanted = [pk_name, *[field.attname for field in fields], *[attname for attname, _ in links]]
        for row in model._base_manager.annotate(**casts).filter(query).values(*dict.fromkeys(wanted)):
            texts = [_as_text(row[field.attname]) for field in fields if row[field.attname] not in (None, "")]
            use_name = everywhere or any(row[attname] in allowed for attname, allowed in links) or any(
                pattern.search(text) for pattern, _ in key_swaps for text in texts
            )
            swaps = key_swaps + (name_swap if use_name else [])
            changes = {}
            for field in fields:
                old = row[field.attname]
                new = _swap(old, swaps)
                if new != old:
                    if isinstance(new, str) and getattr(field, "max_length", None):
                        new = new[: field.max_length]
                    changes[field.attname] = new
            if changes:
                model._base_manager.filter(pk=row[pk_name]).update(**changes)


def _remove_own_records(student, user, actor):
    from announcements.models import Notification
    from documents.models import Document, DocumentStudent
    from documents.services import delete_document
    from letters.models import GeneratedLetter, LetterPurpose

    Notification.objects.filter(recipient=user).delete()
    GeneratedLetter.objects.filter(student=student, purpose=LetterPurpose.REQUEST).delete()
    apps.get_model("appointments", "SupervisorApplicationDraft")._base_manager.filter(student=student).delete()

    documents = Document.objects.filter(Q(student_links__student=student) | Q(uploaded_by=user)).distinct()
    for document in list(documents):
        if document.student_links.exclude(student=student).exists():
            DocumentStudent.objects.filter(document=document, student=student).delete()
        else:
            delete_document(document, actor)

    uploads = apps.get_model("appointments", "SupervisorApplicationDocument")._base_manager.filter(
        application__student=student
    ).exclude(Q(file="") | Q(file__isnull=True))
    stored = list(uploads.values_list("file", flat=True))
    uploads.update(file=None)
    transaction.on_commit(lambda: _delete_files(stored))


def _delete_files(names):
    for name in names:
        try:
            default_storage.delete(name)
        except OSError:
            logger.warning("Could not delete %s", name)


def _clear_section_a(student):
    applications = apps.get_model("appointments", "SupervisorApplication")._base_manager
    cleared = {
        "name": REMOVED_NAME,
        "studentId": removed_matric(student),
        "identityNumber": "",
        "identityType": "",
        "email": removed_email(student),
        "phone": "",
        "address": "",
    }
    for pk, section in applications.filter(student=student, section_a__isnull=False).values_list("pk", "section_a"):
        particulars = section.get("studentParticulars") if isinstance(section, dict) else None
        if not isinstance(particulars, dict):
            continue
        particulars = {**particulars, **{key: value for key, value in cleared.items() if key in particulars}}
        applications.filter(pk=pk).update(section_a={**section, "studentParticulars": particulars})


def remove_student_data(student, actor):
    """Remove one student's personal data. Returns their new record number, or
    ``None`` when someone else removed it first or they are no longer due."""
    student = Student.objects.select_for_update().select_related("user").get(pk=student.pk)
    if student.data_removed_on or not _is_due(student):
        return None
    user = student.user
    registry = StudentRegistry.objects.filter(student=student).first()
    keys = [
        (student.matric_no, removed_matric(student)),
        (user.email, removed_email(student)),
        (user.phone, ""),
        (registry.ic_number if registry else "", ""),
        (registry.passport_number if registry else "", ""),
    ]
    keys = [(value.strip(), replacement) for value, replacement in keys if len((value or "").strip()) >= 5]
    name = " ".join(user.full_name.split())

    _remove_own_records(student, user, actor)
    _clear_section_a(student)
    _replace_everywhere(student, user, keys, name)

    User._base_manager.filter(pk=user.pk).update(
        full_name=REMOVED_NAME,
        email=removed_email(student),
        phone="",
        is_active=False,
        password=make_password(None),
        must_change_password=False,
        email_notifications=False,
        deadline_reminders=False,
    )
    Student._base_manager.filter(pk=student.pk).update(
        matric_no=removed_matric(student), status_reason="", data_removed_on=timezone.localdate()
    )
    StudentRegistry._base_manager.filter(student=student).update(ic_number="", passport_number="", address="")
    blacklist_user_refresh_tokens(user)
    return removed_matric(student)


def remove_students(students, *, actor, reference):
    """Remove each student in its own transaction. Returns (removed numbers, names that failed)."""
    removed, failed, log = [], [], None
    for student in students:
        name = student.user.full_name
        try:
            with transaction.atomic():
                number = remove_student_data(student, actor)
                if number is None:
                    continue
                if log is None:
                    entry = RetentionRemoval.objects.create(
                        reference=reference, removed_by=actor, removed_by_name=actor.full_name, records=[number]
                    )
                else:
                    entry = RetentionRemoval.objects.select_for_update().get(pk=log.pk)
                    entry.records = [*entry.records, number]
                    entry.save(update_fields=["records"])
            log = entry
            removed.append(number)
        except Exception:
            logger.exception("Could not remove the data of student %s", student.pk)
            failed.append(name)
    return removed, failed


def _removal_row(entry):
    return {
        "id": entry.pk,
        "on": timezone.localdate(entry.created_at).isoformat(),
        "reference": entry.reference,
        "count": len(entry.records),
        "by": entry.removed_by_name,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def retention_view(request):
    _require_office_admin(request)
    due, soon = due_for_removal()
    return Response({
        "years": retention_years(),
        "soon": soon,
        "missing": missing_end_dates(),
        "due": [
            {
                "matric": student.matric_no,
                "name": student.user.full_name,
                "programme": student.programme,
                "intake": intake_label(student.intake_semester),
                "avatarText": _initials(student.user.full_name),
                "avatarBg": _avatar_bg(student.matric_no),
                "status": student.get_status_display(),
                "endedOn": ended.isoformat(),
                "dueOn": expires.isoformat(),
            }
            for student, ended, expires in due
        ],
        "removals": [_removal_row(entry) for entry in RetentionRemoval.objects.all()],
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def retention_remove_view(request):
    _require_office_admin(request)
    reference = request.data.get("reference")
    reference = reference.strip() if isinstance(reference, str) else ""
    if not reference:
        return Response({"error": "Enter the disposal approval reference."}, status=status.HTTP_400_BAD_REQUEST)
    if len(reference) > 120:
        return Response({"error": "Keep the reference to 120 characters."}, status=status.HTTP_400_BAD_REQUEST)
    shown = request.data.get("students")
    if not isinstance(shown, list) or not shown or not all(isinstance(matric, str) for matric in shown):
        return Response({"error": "Choose who to remove."}, status=status.HTTP_400_BAD_REQUEST)
    due = {student.matric_no: student for student, _, _ in due_for_removal()[0]}
    chosen = [due[matric] for matric in dict.fromkeys(shown) if matric in due]
    if not chosen:
        return Response({"error": "Nobody on this list is due any more. Reload the page."}, status=status.HTTP_409_CONFLICT)
    removed, failed = remove_students(chosen, actor=request.user, reference=reference)
    return Response({"removed": len(removed), "failed": failed})
