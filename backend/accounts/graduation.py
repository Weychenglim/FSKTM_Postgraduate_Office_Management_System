"""Graduating in one step: the office marks who has graduated.

Unfinished work is checked first, where someone can still fix it. Some of it
stops a student. The rest only warns.
"""
import logging

from django.db import DatabaseError, transaction
from django.utils import timezone

from academics.services import current_effective_semester
from appointments.models import ResearchAmendment
from letters.models import AUTOMATIC_PURPOSES, GeneratedLetter

from .models import ParticipantLifecycleAudit, Student, StudentCompletion, StudentRegistry, StudentSemester
from .participant_lifecycle import ParticipantLifecycleConflict, _set_student_status, student_blockers, transition_student
from .project_stages import P2, project_stages, semesters_before
from .registry_views import _avatar_bg, _initials
from .semester_rules import (
    NOT_REGISTERED,
    STUDIED,
    active_semester,
    intake_label,
    on_leave_now,
    progress_of,
    rows_of,
    rules_by_programme,
    starts_later,
    sync_current,
)
from .semesters import from_parts

logger = logging.getLogger(__name__)

READY, CHECK, STOP = "ready", "check", "stop"
GRADUATED = "GRADUATED"
NOT_SAVED = "The graduation could not be saved. Try again."


class _Skip(Exception):
    pass


def _plural(count, word):
    return f"{count} {word}{'' if count == 1 else 's'}"


def _item(level, code, text, fix="", record_id=None):
    return {"level": level, "code": code, "text": text, "fix": fix, "recordId": record_id}


def _semester_items(progress):
    """What the semesters studied say about finishing."""
    if progress.rule is None:
        return [_item(CHECK, "NO_RULE", "No semester rule for this programme.")]
    if not progress.has_record:
        return [_item(STOP, "NO_RECORD", "No semester record.", "record")]
    short = progress.short_of_minimum
    if short >= 2:
        return [_item(STOP, "TOO_EARLY", f"Only {_plural(progress.studied, 'semester')} studied. The minimum is {progress.minimum}.", "record")]
    items = []
    if short == 1:
        items.append(_item(CHECK, "ONE_BELOW", f"{_plural(progress.studied, 'semester')} studied, 1 below the minimum.", "record"))
    if progress.past_maximum:
        items.append(_item(CHECK, "PAST_MAXIMUM", "Past the maximum semester.", "record"))
    for semester in progress.before_intake:
        items.append(_item(CHECK, "BEFORE_INTAKE", f"{semester.label} is before their intake.", "record"))
    return items


def _workflow_items(student):
    """The same pending work the status service refuses to graduate with."""
    blockers = student_blockers(student)
    items = []
    if blockers["unfinishedMarksTasks"]:
        items.append(_item(STOP, "MARKS", f"{_plural(blockers['unfinishedMarksTasks'], 'unfinished mark')}.", "marks"))
    if blockers["pendingSupervisorApplications"]:
        items.append(_item(STOP, "SUPERVISOR", "Supervisor request still waiting.", "supervisor"))
    if blockers["pendingCoSupervisorNominations"]:
        items.append(_item(STOP, "SUPPORTING", "Supporting supervisor request still waiting.", "supervisor"))
    if blockers["pendingPanelRecommendations"]:
        items.append(_item(STOP, "PANEL", "Panel request still waiting.", "panel"))
    return items


def _warning_items(student):
    """Worth a look first. None of these stops graduation."""
    items = []
    letters = GeneratedLetter.objects.filter(student=student, status=GeneratedLetter.Status.PENDING).exclude(
        purpose__in=AUTOMATIC_PURPOSES
    ).count()
    if letters:
        items.append(_item(CHECK, "LETTERS", f"{_plural(letters, 'letter request')} waiting. They can only be rejected after graduating.", "letters"))
    for row in ResearchAmendment.objects.filter(student_id=student.pk, status__in=ResearchAmendment.PENDING_STATUSES):
        if row.kind == "TRANSFER":
            items.append(_item(CHECK, "TRANSFER", "A programme transfer is waiting. It would be cancelled.", "transfer", row.pk))
        else:
            items.append(_item(CHECK, "RESEARCH", "A research change is waiting. It would be cancelled.", "research"))
    return items


def _person(student):
    return {
        "matric": student.matric_no,
        "name": student.user.full_name,
        "programme": student.programme,
        "intake": intake_label(student.intake_semester),
        "avatarText": _initials(student.user.full_name),
        "avatarBg": _avatar_bg(student.matric_no),
    }


def _summary(student, progress, items):
    levels = {item["level"] for item in items}
    codes = {item["code"] for item in items}
    return {
        **_person(student),
        "studied": progress.studied,
        "minimum": progress.minimum,
        "group": STOP if STOP in levels else CHECK if CHECK in levels else READY,
        "tooEarly": "TOO_EARLY" in codes,
        "early": "ONE_BELOW" in codes,
        "items": items,
    }


def check_student(student, rules=None, progress=None, active=...):
    """One student's check. Too few semesters says enough, so nothing else is looked up."""
    progress = progress_of(student, rules) if progress is None else progress
    active = active_semester() if active is ... else active
    if starts_later(student, active):
        return _summary(student, progress, [_item(STOP, "NOT_STARTED", f"Starts in {intake_label(student.intake_semester)}.")])
    items = _semester_items(progress)
    if not any(item["code"] == "TOO_EARLY" for item in items):
        items = [*_workflow_items(student), *items, *_warning_items(student)]
    return _summary(student, progress, items)


def _with_progress(students):
    rules = rules_by_programme()
    registries = {row.student_id: row for row in StudentRegistry.objects.filter(student__in=students)}
    for student in students:
        yield student, progress_of(student, rules, rows_of(student), registries.get(student.pk))


def _students():
    return Student.objects.select_related("user").prefetch_related("semesters").order_by("user__full_name")


def last_semesters():
    """The semester a student may have finished on: the active one, or one before it when they are marked late."""
    portal = current_effective_semester()
    return [portal, *semesters_before(portal)] if portal else []


def _on_p2(students):
    ids = [student.pk for student in students]
    on_p2 = set()
    for semester in last_semesters():
        on_p2 |= {pk for pk, answer in project_stages(semester, ids).items() if answer.stage == P2}
    return on_p2


def overview():
    """Every Active student near or past the minimum, by group, for marking as graduated.
    Students well below it, or who have not started yet, are only counted."""
    groups = {READY: [], CHECK: [], STOP: []}
    too_early = 0
    active = active_semester()
    students = list(_students().filter(status=Student.Status.ACTIVE))
    on_p2 = _on_p2(students)
    for student, progress in _with_progress(students):
        if starts_later(student, active) or (progress.rule is not None and progress.has_record and progress.short_of_minimum >= 2):
            too_early += 1
            continue
        result = {**check_student(student, progress=progress, active=active), "onP2": student.pk in on_p2}
        groups[result["group"]].append(result)
    return {**groups, "tooEarly": too_early}


def _matched(matrics):
    """(students found, the numbers nobody has), keeping each number once."""
    wanted = {}
    for matric in matrics:
        text = str(matric).strip()
        if text:
            wanted.setdefault(text.casefold(), text)
    found = [student for student in _students() if student.matric_no.casefold() in wanted]
    known = {student.matric_no.casefold() for student in found}
    return found, [text for key, text in wanted.items() if key not in known]


def _not_found(matric):
    return {"matric": matric, "name": "", "why": "Not found in the portal."}


def _graduate_one(student_id, last, actor, early_approved):
    student = Student.objects.select_for_update().select_related("user").get(pk=student_id)
    if student.status != Student.Status.ACTIVE:
        raise _Skip(f"Their status is {student.get_status_display()}.")
    rows = rows_of(student)
    semesters = [(row, from_parts(row.session, row.term)) for row in rows]
    final = next((row for row, semester in semesters if semester == last), None)
    if final is None:
        raise _Skip(f"Not on {last.label}.")
    if final.outcome != STUDIED:
        raise _Skip(f"{final.get_outcome_display()} in {last.label}.")
    later = [row for row, semester in semesters if semester and semester.key > last.key]
    if any(row.outcome not in (STUDIED, NOT_REGISTERED) for row in later):
        raise _Skip("Has a later semester on record.")
    removed = [row.pk for row in later]
    removed_history = [
        {"id": row.pk, "session": row.session, "term": row.term, "outcome": row.outcome,
         "note": row.note, "createdById": row.created_by_id, "createdAt": row.created_at.isoformat(),
         "updatedAt": row.updated_at.isoformat()} for row in later
    ]
    for row in later:
        row.delete()
    sync_current(student)
    student = Student.objects.select_related("user").get(pk=student_id)
    check = check_student(student)
    stopped = [item["text"] for item in check["items"] if item["level"] == STOP]
    if stopped:
        raise _Skip(stopped[0])
    if check["early"] and not early_approved:
        raise _Skip("Finishing one semester early needs approval.")
    StudentCompletion.objects.update_or_create(
        student=student,
        defaults={
            "last_session": last.session,
            "last_term": last.term,
            "early_approved": check["early"],
            "marked_by": actor,
            "marked_at": timezone.now(),
        },
    )
    transition_student(
        matric_no=student.matric_no,
        actor=actor,
        target_status=GRADUATED,
        reason=f"Finished studies. Last semester: {last.label}.",
        early_approved=check["early"],
        details={"lastSession": last.session, "lastTerm": last.term, "earlyApproved": check["early"],
                 "removedSemesters": removed, "removedSemesterHistory": removed_history},
    )


def graduate(matrics, *, last, actor, early_approved=()):
    """Graduate each student separately, so one problem does not stop the others."""
    approved = {str(matric).strip().casefold() for matric in early_approved}
    found, missing = _matched(matrics)
    graduated, skipped = [], [_not_found(matric) for matric in missing]
    for student in found:
        name = student.user.full_name
        try:
            with transaction.atomic():
                _graduate_one(student.pk, last, actor, student.matric_no.casefold() in approved)
        except (_Skip, ParticipantLifecycleConflict, ValueError) as exc:
            skipped.append({"matric": student.matric_no, "name": name, "why": str(exc)})
        except DatabaseError:
            logger.exception("Student %s could not be graduated.", student.pk)
            skipped.append({"matric": student.matric_no, "name": name, "why": NOT_SAVED})
        else:
            graduated.append({"matric": student.matric_no, "name": name})
    return {"graduated": graduated, "skipped": skipped}


def _restore_removed_semesters(student):
    """Put back the semesters after the last one that graduating removed, so a
    Not registered semester still stops new work once the graduation is undone."""
    graduated = ParticipantLifecycleAudit.objects.filter(student=student, new_status=GRADUATED).first()
    history = (graduated.affected_records or {}).get("removedSemesterHistory") if graduated else None
    restored = []
    for item in history or []:
        if student.semesters.filter(session=item["session"], term=item["term"]).exists():
            continue
        row = StudentSemester.objects.create(
            student=student,
            session=item["session"],
            term=item["term"],
            outcome=item["outcome"],
            note=item.get("note", ""),
            created_by_id=item.get("createdById"),
        )
        restored.append(row.pk)
    if restored:
        sync_current(student)
    return restored


@transaction.atomic
def correct_graduation(matric, *, actor, reason):
    """Undo a wrong graduation: back to Active, or to leave when this semester is leave. Closed appointments stay closed."""
    student = Student.objects.select_for_update().select_related("user").get(matric_no__iexact=matric)
    if student.status != Student.Status.GRADUATED:
        raise ParticipantLifecycleConflict("Only a graduated student can be corrected.", {})
    StudentCompletion.objects.filter(pk=student.pk).delete()
    restored = _restore_removed_semesters(student)
    target = Student.Status.DEFERRED if on_leave_now(student) else Student.Status.ACTIVE
    _set_student_status(
        student, target=target, actor=actor, reason=reason, affected={"correction": True, "restoredSemesters": restored}
    )
    student.refresh_from_db()
    return student
