"""How far along a student is, against their programme's minimum and maximum.

The minimum counts semesters actually studied. The maximum is a fixed semester
counted from the intake in normal semesters, as the office's own letters do it:
personal leave does not move it, medical or mobility leave and an extension do.
"""
from dataclasses import dataclass

from django.db import transaction

from .models import ProgrammeRule, Student, StudentCompletion, StudentRegistry, StudentSemester, StudentSemesterMove
from .registry_programmes import programme_key
from .semesters import Semester, following, from_parts, nth_normal, read, seeded_semesters

STUDIED = StudentSemester.Outcome.STUDIED
LEAVE = StudentSemester.Outcome.LEAVE
NOT_REGISTERED = StudentSemester.Outcome.NOT_REGISTERED
EXEMPT_LEAVE = (StudentSemester.Outcome.LEAVE_MEDICAL, StudentSemester.Outcome.LEAVE_MOBILITY)
LEAVE_OUTCOMES = (LEAVE, *EXEMPT_LEAVE)
NOT_STARTED = "Not started"


def _rule_start(rule):
    start = from_parts(rule.from_session, rule.from_term)
    return start.key if start else (0, 0)


def rules_by_programme():
    """Each programme's rules, earliest first."""
    rules = {}
    for rule in ProgrammeRule.objects.all():
        rules.setdefault(programme_key(rule.programme), []).append(rule)
    for group in rules.values():
        group.sort(key=_rule_start)
    return rules


def rule_for(programme, rules=None, intake=None):
    """The rule for a student on this intake: the latest one that had started by
    then. A student whose intake is unknown follows the newest rule."""
    group = (rules_by_programme() if rules is None else rules).get(programme_key(programme), [])
    if not group:
        return None
    if intake is None:
        return group[-1]
    chosen = group[0]
    for rule in group:
        if _rule_start(rule) <= intake.key:
            chosen = rule
    return chosen


def start_of(student, rows):
    """The semester a student began: their intake, or their first semester on record."""
    start = read(student.intake_semester)
    if start is None and rows:
        start = from_parts(rows[0].session, rows[0].term)
    return start


def intake_label(text):
    """An intake in the portal's own wording, or as written when it cannot be read."""
    intake = read(text)
    return intake.label if intake else (text or "")


def active_semester():
    from academics.services import current_effective_semester

    portal = current_effective_semester()
    return from_parts(portal.academic_session, portal.term) if portal else None


def starts_later(student, semester):
    """Whether a student's intake comes after this semester, so they have not started by then."""
    intake = read(student.intake_semester)
    return bool(intake and semester and intake.key > semester.key)


def _registry(student):
    return StudentRegistry.objects.filter(student_id=student.pk).first()


def shown_status(student, active=...):
    """The one status the office and the student see."""
    if student.status != Student.Status.ACTIVE:
        return student.get_status_display()
    return NOT_STARTED if starts_later(student, active_semester() if active is ... else active) else Student.Status.ACTIVE.label


def enrolment_problem(student):
    """Why an Active student is not enrolled right now, in words for the student, or None."""
    active = active_semester()
    if active is None:
        return None
    if starts_later(student, active):
        return "Your studies have not started yet. Contact the PG Office if you need a letter."
    row = student.semesters.filter(session=active.session, term=active.term).first()
    if row is not None and row.outcome == NOT_REGISTERED:
        return "You are not registered for this semester. Contact the PG Office if you need a letter."
    return None


def rows_of(student):
    return sorted(
        student.semesters.all(),
        key=lambda row: from_parts(row.session, row.term).key if from_parts(row.session, row.term) else (0, 0),
    )


@dataclass
class Progress:
    rule: ProgrammeRule | None
    rows: list
    studied: int
    extension: int
    extension_reason: str
    current: Semester | None
    maximum_semester: Semester | None
    intake: Semester | None = None

    @property
    def _semesters(self):
        return [semester for semester in (from_parts(row.session, row.term) for row in self.rows) if semester]

    @property
    def before_intake(self):
        """Semesters on the record from before the intake, which should not be counted."""
        return [s for s in self._semesters if self.intake and s.key < self.intake.key]

    @property
    def starts_after_intake(self):
        """Whether the record begins later than the intake, so semesters may be missing."""
        semesters = self._semesters
        return bool(self.intake and semesters and semesters[0].key > self.intake.key)

    @property
    def has_record(self):
        return bool(self.rows)

    @property
    def minimum(self):
        return self.rule.min_semesters if self.rule else None

    @property
    def maximum(self):
        return self.rule.max_semesters if self.rule else None

    @property
    def short_of_minimum(self):
        return max(self.minimum - self.studied, 0) if self.rule else 0

    @property
    def past_maximum(self):
        return bool(self.current and self.maximum_semester and self.current.key > self.maximum_semester.key)

    @property
    def last_semester(self):
        return bool(self.current and self.maximum_semester and self.current.key == self.maximum_semester.key)


def progress_of(student, rules=None, rows=None, registry=...):
    rows = rows_of(student) if rows is None else rows
    start = start_of(student, rows)
    rule = rule_for(student.programme, rules, start)
    registry = _registry(student) if registry is ... else registry
    studied = 0
    exempt = 0
    current = None
    for row in rows:
        semester = from_parts(row.session, row.term)
        if semester is None:
            continue
        current = semester
        if row.outcome == STUDIED and (not semester.is_special or rule is None or rule.special_counts):
            studied += 1
        if row.outcome in EXEMPT_LEAVE and not semester.is_special:
            exempt += 1
    extension = registry.extension_semesters if registry else 0
    maximum_semester = nth_normal(start, rule.max_semesters + exempt + extension) if rule and start else None
    return Progress(
        rule=rule,
        rows=rows,
        studied=studied,
        extension=extension,
        extension_reason=registry.extension_reason if registry else "",
        current=current,
        maximum_semester=maximum_semester,
        intake=read(student.intake_semester),
    )


def expected_completion(progress):
    """The semester a student reaches the programme's minimum, studying every
    semester in the plan from the last one on the record, the Special Semester too
    when it counts. None without a rule or without semesters on the record, where
    it would only be a guess."""
    if progress.rule is None or progress.current is None:
        return None
    semester = progress.current
    for _ in range(progress.short_of_minimum):
        semester = following(semester, progress.rule.special_counts)
    return semester


def maximum_flag(student, rules=None, registry=...):
    """Whether an Active student is on their last allowed semester, or past it."""
    if student.status != student.Status.ACTIVE:
        return ""
    progress = progress_of(student, rules, registry=registry)
    return "past" if progress.past_maximum else "last" if progress.last_semester else ""


def minimum_problem(student, *, early_approved=False, rules=None):
    """Why this student cannot graduate yet because of the semesters studied, or None.

    Regulation 20(3) allows finishing one semester early, so that needs approval.
    Anything further below the minimum is refused.
    """
    progress = progress_of(student, rules)
    if progress.rule is None:
        return None
    name = student.user.full_name
    if not progress.has_record:
        return f"{name} has no semester record. Add their semesters on the Student Record first."
    short = progress.short_of_minimum
    if short == 0 or (short == 1 and early_approved):
        return None
    if short == 1:
        return (
            f"{name} has studied {progress.studied} of the minimum {progress.minimum} semesters. "
            "Finishing one semester early needs approval, and it can only be recorded in Student Registry."
        )
    return f"{name} has studied {progress.studied} of the minimum {progress.minimum} semesters, so they cannot graduate yet."


def sync_current(student):
    """The record's current semester follows the student's latest semester."""
    rows = rows_of(student)
    latest = from_parts(rows[-1].session, rows[-1].term) if rows else None
    if rows and latest is None:
        return
    label = latest.label if latest else ""
    registry = _registry(student)
    if registry is None and not label:
        return
    if registry is None:
        registry = StudentRegistry.objects.create(student=student)
    if registry.current_semester != label:
        registry.current_semester = label
        registry.save(update_fields=["current_semester", "updated_at"])


@transaction.atomic
def record_semester(student, semester, *, actor=None, outcome=STUDIED, note=""):
    """Add one semester to a student's record. Returns (row, created)."""
    row, created = StudentSemester.objects.get_or_create(
        student=student,
        session=semester.session,
        term=semester.term,
        defaults={"outcome": outcome, "note": note, "created_by": actor},
    )
    if created:
        sync_current(student)
    return row, created


GRADUATED_LOCK = "This student has graduated. Correct the graduation before changing their semesters."


def graduated(student):
    return student.status == Student.Status.GRADUATED or StudentCompletion.objects.filter(student=student).exists()


def on_leave_now(student):
    """Whether the active semester is recorded as leave."""
    active = active_semester()
    return active is not None and student.semesters.filter(
        session=active.session, term=active.term, outcome__in=LEAVE_OUTCOMES,
    ).exists()


def status_follows_row(student, actor, session, term):
    """The active semester's row is the one record of leave, so the status follows it. Other rows leave the status alone."""
    from .participant_lifecycle import transition_student

    active = active_semester()
    if active is None or (session, term) != (active.session, active.term):
        return
    on_leave = on_leave_now(student)
    if student.status == Student.Status.ACTIVE and on_leave:
        transition_student(matric_no=student.matric_no, actor=actor, target_status="DEFERRED", reason="Recorded as leave on the student's semesters")
    elif student.status == Student.Status.DEFERRED and not on_leave:
        transition_student(matric_no=student.matric_no, actor=actor, target_status="ACTIVE", reason="No longer on leave this semester")


def on_semester(semester):
    return StudentSemester.objects.filter(session=semester.session, term=semester.term).values("student_id")


def not_on_semester(semester):
    """(students to update, how many start later). A student whose intake is after this semester has not begun."""
    students = (
        Student.objects.filter(status=Student.Status.ACTIVE)
        .exclude(pk__in=on_semester(semester))
        .select_related("user", "registry")
        .order_by("user__full_name")
    )
    ready, later = [], 0
    for student in students:
        if starts_later(student, semester):
            later += 1
        else:
            ready.append(student)
    return ready, later


def put_on_semester(students, semester, *, outcome, actor, note=""):
    """Add this semester to each student, and make it their current one."""
    StudentSemester.objects.bulk_create(
        [
            StudentSemester(
                student=student, session=semester.session, term=semester.term, outcome=outcome, note=note, created_by=actor,
            )
            for student in students
        ],
        ignore_conflicts=True,
    )
    registries = {row.student_id: row for row in StudentRegistry.objects.filter(student__in=students)}
    missing, changed = [], []
    for student in students:
        registry = registries.get(student.pk)
        if registry is None:
            missing.append(StudentRegistry(student=student, current_semester=semester.label))
            continue
        current = read(registry.current_semester)
        if current is None or current.key < semester.key:
            registry.current_semester = semester.label
            changed.append(registry)
    StudentRegistry.objects.bulk_create(missing)
    StudentRegistry.objects.bulk_update(changed, ["current_semester"])


def settle_leaves(semester, *, actor):
    """Leave is one semester at a time, so a new semester ends it unless leave is already recorded for it, and
    starts the leave recorded for it in advance. Returns the ids of the students who came back."""
    from academics.services import SemesterConflict
    from .participant_lifecycle import ParticipantLifecycleConflict, transition_student

    def change(student, target, reason, problem):
        try:
            transition_student(matric_no=student.matric_no, actor=actor, target_status=target, reason=reason)
        except (ParticipantLifecycleConflict, PermissionError, ValueError) as exc:
            raise SemesterConflict(f"{problem} for {student.matric_no}. Review the student status and retry.") from exc

    on_leave = on_semester(semester).filter(outcome__in=LEAVE_OUTCOMES)
    ended = []
    for student in Student.objects.filter(status=Student.Status.DEFERRED).exclude(pk__in=on_leave).order_by("pk"):
        if starts_later(student, semester):
            continue
        change(student, "ACTIVE", f"Semester leave ended when {semester.label} started", "Could not end leave")
        ended.append(student.pk)
    for student in Student.objects.filter(status=Student.Status.ACTIVE, pk__in=on_leave).order_by("pk"):
        change(student, "DEFERRED", f"Leave was recorded for {semester.label}", "Could not start the recorded leave")
    return ended


@transaction.atomic
def move_everyone_on(portal, actor=None):
    """Activating a semester moves everyone on it. Leave is for normal semesters, so at a Special Semester it
    ends but the student is not put on it: the office adds anyone who registered."""
    from academics.services import SemesterConflict

    semester = from_parts(portal.academic_session, portal.term)
    if semester is None:
        raise SemesterConflict("Check the academic session and term before activating this semester.")
    back = settle_leaves(semester, actor=actor)
    active = list(Student.objects.filter(status=Student.Status.ACTIVE).select_for_update().order_by("pk"))
    skip = set(on_semester(semester).values_list("student_id", flat=True))
    if semester.is_special:
        skip.update(back)
    moving = [student for student in active if student.pk not in skip and not starts_later(student, semester)]
    put_on_semester(moving, semester, outcome=STUDIED, actor=actor)
    if not moving and not back:
        return None
    return StudentSemesterMove.objects.create(
        session=semester.session,
        term=semester.term,
        moved_count=len(moving),
        back_from_leave_count=len(back),
        moved_by=actor,
        automatic=True,
    )


def leave_problem(student):
    """Why a student cannot take leave from the active semester, or None."""
    semester = active_semester()
    if semester is None:
        return "There is no active semester."
    if starts_later(student, semester):
        return "This student has not started yet."
    row = student.semesters.filter(session=semester.session, term=semester.term).first()
    if semester.is_special and row is None:
        return "This student is not taking the Special Semester."
    if row is not None and row.outcome == NOT_REGISTERED:
        return f"This student is not registered for {semester.label}. Correct that semester on the Student Record first."
    return None


def mark_current_semester_as_leave(student, *, actor=None):
    """A student who defers has withdrawn from the semester they are on."""
    note = "Deferred during this semester"
    row, _ = record_semester(student, active_semester(), actor=actor, outcome=LEAVE, note=note)
    if row.outcome not in LEAVE_OUTCOMES:
        row.outcome, row.note = LEAVE, note
        row.save(update_fields=["outcome", "note", "updated_at"])


def restore_current_semester_after_leave(student):
    semester = active_semester()
    if semester:
        row = student.semesters.filter(
            session=semester.session, term=semester.term, outcome__in=LEAVE_OUTCOMES,
        ).first()
        if row:
            row.outcome = STUDIED
            row.note = ""
            row.save(update_fields=["outcome", "note", "updated_at"])


def seed_student(student, *, actor=None, note="From the intake and current semester"):
    """Give a student with no semesters yet the ones their record implies."""
    if student.semesters.exists():
        return
    registry = _registry(student)
    semesters = seeded_semesters(student.intake_semester, registry.current_semester if registry else "", with_special=True)
    StudentSemester.objects.bulk_create(
        [
            StudentSemester(student=student, session=s.session, term=s.term, note=note, created_by=actor)
            for s in semesters
        ],
        ignore_conflicts=True,
    )


def _trailing(rows, outcomes):
    count = 0
    for row in reversed(rows):
        if row.outcome not in outcomes:
            break
        count += 1
    return count


def limit_warnings(progress):
    """Where a student stands against UM's limits. The portal only warns: the Faculty decides."""
    normal = [row for row in progress.rows if (semester := from_parts(row.session, row.term)) and not semester.is_special]
    warnings = []
    missed = _trailing(normal, (NOT_REGISTERED,))
    if missed >= 3:
        warnings.append({"level": "stop", "code": "NOT_REGISTERED", "text": f"Did not register for {missed} semesters in a row. Candidature ends under Regulation 5(5)."})
    elif missed == 2:
        warnings.append({"level": "check", "code": "NOT_REGISTERED", "text": "Did not register for 2 semesters in a row. A third ends candidature (Regulation 5(5))."})
    personal = sum(1 for row in normal if row.outcome == LEAVE)
    if personal > 2:
        warnings.append({"level": "stop", "code": "PERSONAL_LEAVE", "text": f"Personal leave limit exceeded: {personal} semesters used, 2 allowed (Regulation 8)."})
    elif personal == 2:
        warnings.append({"level": "check", "code": "PERSONAL_LEAVE", "text": "Personal leave limit reached: 2 of 2 semesters used (Regulation 8)."})
    medical = _trailing(normal, (StudentSemester.Outcome.LEAVE_MEDICAL,))
    if medical >= 4:
        warnings.append({"level": "stop", "code": "MEDICAL_LEAVE", "text": f"On medical leave for {medical} semesters in a row. The Faculty may end candidature (Regulation 9(1))."})
    if progress.past_maximum and progress.extension >= 3:
        warnings.append({"level": "stop", "code": "FAILED_AND_EXIT", "text": "Past the maximum period with all 3 extension semesters used. Outcome: Failed and Exit (Regulation 55)."})
    return warnings


def serialize_row(row):
    semester = from_parts(row.session, row.term)
    return {
        "id": row.pk,
        "session": row.session,
        "term": row.term,
        "label": semester.label if semester else f"{row.get_term_display()}, {row.session}",
        "outcome": row.outcome,
        "outcomeLabel": row.get_outcome_display(),
        "note": row.note,
    }


def serialize_progress(student, rules=None):
    progress = progress_of(student, rules)
    return {
        "matric": student.matric_no,
        "studied": progress.studied,
        "minimum": progress.minimum,
        "maximum": progress.maximum,
        "specialCounts": progress.rule.special_counts if progress.rule else True,
        "hasRule": progress.rule is not None,
        "hasRecord": progress.has_record,
        "shortOfMinimum": progress.short_of_minimum,
        "maximumSemester": progress.maximum_semester.label if progress.maximum_semester else "",
        "currentSemester": progress.current.label if progress.current else "",
        "lastSemester": progress.last_semester,
        "pastMaximum": progress.past_maximum,
        "intake": intake_label(student.intake_semester),
        "beforeIntake": [semester.label for semester in progress.before_intake],
        "startsAfterIntake": progress.starts_after_intake,
        "extensionSemesters": progress.extension,
        "extensionReason": progress.extension_reason,
        "warnings": limit_warnings(progress),
        "graduated": graduated(student),
        "rows": [serialize_row(row) for row in progress.rows],
    }
