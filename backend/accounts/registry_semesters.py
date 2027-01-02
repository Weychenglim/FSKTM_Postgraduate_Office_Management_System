"""Programme rules and each student's semesters, as Student Registry edits them."""
from collections import Counter

from django.db import transaction
from django.db.models import Count
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import (
    ProgrammeRule,
    ProgrammeRuleChange,
    Student,
    StudentRegistry,
    StudentSemester,
    StudentSemesterMove,
)
from .programmes import APPROVED_PROGRAMMES
from .registry_programmes import programme_key
from .registry_views import (
    _avatar_bg,
    _find_readable_student,
    _find_student,
    _initials,
    _registry_or_none,
    _require_office_admin,
)
from .participant_lifecycle import ParticipantLifecycleConflict
from .semester_rules import (
    GRADUATED_LOCK,
    LEAVE_OUTCOMES,
    graduated,
    intake_label,
    limit_warnings,
    not_on_semester,
    on_semester,
    progress_of,
    put_on_semester,
    record_semester,
    rows_of,
    rule_for,
    rules_by_programme,
    serialize_progress,
    settle_leaves,
    start_of,
    starts_later,
    status_follows_row,
    sync_current,
)
from .semesters import SEMESTER_I, SEMESTER_II, from_parts
from .semesters import read as read_semester

MAX_EXTENSION = 3
ON_THE_LIST = [StudentSemester.Outcome.STUDIED, StudentSemester.Outcome.NOT_REGISTERED]


def _held(student):
    """The student as saved now, locked so nobody else changes their semesters or status meanwhile."""
    return Student.objects.select_for_update(of=("self",)).select_related("user").get(pk=student.pk)


def _rule_from(rule):
    start = from_parts(rule.from_session, rule.from_term)
    return start.label if start else ""


def _rule_values(rule):
    return {
        "programme": rule.programme,
        "appliesFrom": _rule_from(rule),
        "minSemesters": rule.min_semesters,
        "maxSemesters": rule.max_semesters,
        "specialCounts": rule.special_counts,
        "researchCourseCode": rule.research_course_code,
        "researchCourseName": rule.research_course_name,
    }


def _changed(rule):
    changed = rule.updated_by if rule else None
    return {
        "changedBy": changed.full_name if changed else "",
        "changedAt": rule.updated_at.isoformat() if changed else None,
    }


def _serialize_later_rule(rule, counts):
    return {
        "id": rule.pk,
        "fromLabel": _rule_from(rule),
        "minSemesters": rule.min_semesters,
        "maxSemesters": rule.max_semesters,
        "specialCounts": rule.special_counts,
        "researchCourseCode": rule.research_course_code,
        "researchCourseName": rule.research_course_name,
        "activeStudents": counts.get(rule.pk, 0),
        **_changed(rule),
    }


def _serialize_rule(programme, group, counts, students):
    rule = group[0] if group else None
    return {
        "programme": programme,
        "hasRule": rule is not None,
        "minSemesters": rule.min_semesters if rule else None,
        "maxSemesters": rule.max_semesters if rule else None,
        "specialCounts": rule.special_counts if rule else True,
        "researchCourseCode": rule.research_course_code if rule else "",
        "researchCourseName": rule.research_course_name if rule else "",
        "source": rule.source if rule else "",
        "activeStudents": counts.get(rule.pk, 0) if rule else students.get(programme_key(programme), 0),
        "laterRules": [_serialize_later_rule(later, counts) for later in group[1:]],
        **_changed(rule),
    }


class ProgrammeRuleSerializer(serializers.Serializer):
    programme = serializers.ChoiceField(choices=APPROVED_PROGRAMMES)
    minSemesters = serializers.IntegerField(min_value=1, max_value=20)
    maxSemesters = serializers.IntegerField(min_value=1, max_value=20)
    specialCounts = serializers.BooleanField()
    fromSession = serializers.CharField(max_length=9, allow_blank=True, required=False, default="")
    fromTerm = serializers.ChoiceField(choices=[SEMESTER_I, SEMESTER_II], allow_blank=True, required=False, default="")
    researchCourseCode = serializers.RegexField(
        r"^\s*[A-Za-z]{3}\d{4}\s*$", max_length=16, allow_blank=True, required=False,
        error_messages={"invalid": "Enter a course code like WQD7025."},
    )
    researchCourseName = serializers.CharField(max_length=120, allow_blank=True, required=False)

    def validate(self, attrs):
        if "researchCourseCode" in attrs:
            attrs["researchCourseCode"] = attrs["researchCourseCode"].strip().upper()
        if attrs["minSemesters"] > attrs["maxSemesters"]:
            raise serializers.ValidationError(
                {"minSemesters": ["The minimum cannot be more than the maximum."]}
            )
        attrs["fromSession"] = attrs["fromSession"].strip()
        if bool(attrs["fromSession"]) != bool(attrs["fromTerm"]) or (
            attrs["fromSession"] and from_parts(attrs["fromSession"], attrs["fromTerm"]) is None
        ):
            raise serializers.ValidationError({"fromSession": ["Choose the first intake this rule covers."]})
        return attrs


def _all_rules():
    rules = rules_by_programme()
    counts, students = {}, {}
    active = Student.objects.filter(status=Student.Status.ACTIVE).prefetch_related("semesters")
    for student in active:
        key = programme_key(student.programme)
        students[key] = students.get(key, 0) + 1
        rule = rule_for(student.programme, rules, start_of(student, rows_of(student)))
        if rule:
            counts[rule.pk] = counts.get(rule.pk, 0) + 1
    return [
        _serialize_rule(programme, rules.get(programme_key(programme), []), counts, students)
        for programme in APPROVED_PROGRAMMES
    ]


def _record_rule_change(actor, rule, before, after):
    ProgrammeRuleChange.objects.create(
        rule=rule, actor=actor, actor_name=actor.full_name, before_values=before, after_values=after,
    )


@api_view(["GET", "PUT"])
@permission_classes([IsAuthenticated])
def programme_rules_view(request):
    """Office: how long each approved programme takes, for each intake a rule covers."""
    _require_office_admin(request)
    if request.method == "GET":
        return Response({"rules": _all_rules()})
    serializer = ProgrammeRuleSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    with transaction.atomic():
        same_programme = ProgrammeRule.objects.select_for_update().filter(programme=data["programme"])
        if data["fromSession"] and not same_programme.filter(from_session="").exists():
            return Response(
                {"error": "Set this programme's rule before adding one for new intakes."},
                status=status.HTTP_409_CONFLICT,
            )
        rule = same_programme.filter(from_session=data["fromSession"], from_term=data["fromTerm"]).first()
        if rule is None and data["fromTerm"] == SEMESTER_II:
            return Response(
                {"fromSession": ["Choose a Semester I intake, like 2026/2027 Semester I."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        before = _rule_values(rule) if rule else {}
        if rule is None:
            rule = ProgrammeRule(programme=data["programme"], from_session=data["fromSession"], from_term=data["fromTerm"])
        rule.min_semesters = data["minSemesters"]
        rule.max_semesters = data["maxSemesters"]
        rule.special_counts = data["specialCounts"]
        base = same_programme.filter(from_session="").first()
        for field, key in (("research_course_code", "researchCourseCode"), ("research_course_name", "researchCourseName")):
            if key in data:
                setattr(rule, field, data[key])
            elif rule.pk is None and base is not None:
                setattr(rule, field, getattr(base, field))
        rule.updated_by = request.user
        rule.save()
        after = _rule_values(rule)
        if before != after:
            _record_rule_change(request.user, rule, before, after)
    return Response({"rules": _all_rules()})


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def programme_rule_detail_view(request, rule_id):
    """Office: remove a rule for new intakes. Those students go back to the rule before it."""
    _require_office_admin(request)
    with transaction.atomic():
        rule = ProgrammeRule.objects.select_for_update().filter(pk=rule_id).first()
        if rule is None:
            return Response({"error": "That rule has already gone."}, status=status.HTTP_404_NOT_FOUND)
        if not rule.from_session:
            return Response({"error": "A programme always keeps its first rule."}, status=status.HTTP_409_CONFLICT)
        _record_rule_change(request.user, rule, _rule_values(rule), {})
        rule.delete()
    return Response({"rules": _all_rules()})


class AddSemesterSerializer(serializers.Serializer):
    session = serializers.CharField(max_length=9)
    term = serializers.ChoiceField(choices=StudentSemester.Term.choices)
    outcome = serializers.ChoiceField(
        choices=StudentSemester.Outcome.choices, default=StudentSemester.Outcome.STUDIED
    )
    note = serializers.CharField(max_length=255, allow_blank=True, required=False, default="")


class ChangeSemesterSerializer(serializers.Serializer):
    outcome = serializers.ChoiceField(choices=StudentSemester.Outcome.choices, required=False)
    note = serializers.CharField(max_length=255, allow_blank=True, required=False)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def student_semesters_view(request, matric_no):
    """A student's semesters and how far along they are. Only the office adds to them."""
    if request.method == "GET":
        student, error = _find_readable_student(request, matric_no)
        if error:
            return error
        return Response(serialize_progress(student))
    _require_office_admin(request)
    student, error = _find_student(matric_no)
    if error:
        return error
    serializer = AddSemesterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    semester = from_parts(data["session"], data["term"])
    if semester is None:
        return Response(
            {"session": ["Use a session with consecutive years, like 2026/2027."]},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        with transaction.atomic():
            student = _held(student)
            if graduated(student):
                return Response({"error": GRADUATED_LOCK}, status=status.HTTP_409_CONFLICT)
            if starts_later(student, semester):
                return Response(
                    {"error": f"{semester.label} is before this student's intake."},
                    status=status.HTTP_409_CONFLICT,
                )
            _, created = record_semester(
                student, semester, actor=request.user, outcome=data["outcome"], note=data["note"].strip()
            )
            if created:
                status_follows_row(student, request.user, semester.session, semester.term)
    except ParticipantLifecycleConflict as exc:
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
    if not created:
        return Response(
            {"error": f"{semester.label} is already on this student's record."},
            status=status.HTTP_409_CONFLICT,
        )
    student.refresh_from_db()
    return Response(serialize_progress(student), status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def student_semester_detail_view(request, matric_no, row_id):
    """Office: correct or remove one semester on a student's record."""
    _require_office_admin(request)
    student, error = _find_student(matric_no)
    if error:
        return error
    try:
        with transaction.atomic():
            student = _held(student)
            row = student.semesters.filter(pk=row_id).first()
            if row is None:
                return Response({"error": "That semester is no longer on this record."}, status=status.HTTP_404_NOT_FOUND)
            if request.method == "DELETE":
                if graduated(student):
                    return Response({"error": GRADUATED_LOCK}, status=status.HTTP_409_CONFLICT)
                row.delete()
            else:
                serializer = ChangeSemesterSerializer(data=request.data)
                serializer.is_valid(raise_exception=True)
                changes = serializer.validated_data
                if "outcome" in changes and changes["outcome"] != row.outcome and graduated(student):
                    return Response({"error": GRADUATED_LOCK}, status=status.HTTP_409_CONFLICT)
                for field, value in changes.items():
                    setattr(row, field, value.strip() if field == "note" else value)
                row.save()
            sync_current(student)
            status_follows_row(student, request.user, row.session, row.term)
    except ParticipantLifecycleConflict as exc:
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
    student.refresh_from_db()
    return Response(serialize_progress(student))


class ExtensionSerializer(serializers.Serializer):
    semesters = serializers.IntegerField(min_value=0, max_value=MAX_EXTENSION)
    reason = serializers.CharField(max_length=255, allow_blank=True, required=False, default="")

    def validate(self, attrs):
        attrs["reason"] = attrs["reason"].strip()
        if attrs["semesters"] and not attrs["reason"]:
            raise serializers.ValidationError({"reason": ["Enter the reason for the extension."]})
        return attrs


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
def student_extension_view(request, matric_no):
    """Office: semesters the Dean added past the maximum (three at most)."""
    _require_office_admin(request)
    student, error = _find_student(matric_no)
    if error:
        return error
    serializer = ExtensionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        student = _held(student)
        registry, _ = StudentRegistry.objects.get_or_create(student=student)
        registry.extension_semesters = serializer.validated_data["semesters"]
        registry.extension_reason = serializer.validated_data["reason"] if registry.extension_semesters else ""
        registry.save(update_fields=["extension_semesters", "extension_reason", "updated_at"])
    return Response(serialize_progress(student))


def _active_semester():
    from academics.services import current_effective_semester

    portal = current_effective_semester()
    if portal is None:
        return None, None
    return portal, from_parts(portal.academic_session, portal.term)


def _move_payload(portal, semester):
    waiting, not_started = not_on_semester(semester)
    last = (
        StudentSemesterMove.objects.filter(session=semester.session, term=semester.term)
        .select_related("moved_by")
        .first()
    )
    return {
        "semester": {
            "id": portal.pk,
            "label": semester.label,
            "session": semester.session,
            "term": semester.term,
            "isSpecial": semester.is_special,
        },
        "waiting": len(waiting),
        "notStarted": not_started,
        "lastMove": {
            "by": last.moved_by.full_name if last.moved_by else "",
            "at": last.created_at.isoformat(),
            "moved": last.moved_count,
            "leftOut": last.left_out_count,
            "backFromLeave": last.back_from_leave_count,
            "automatic": last.automatic,
        } if last else None,
    }


def _on_semester_rows(semester):
    rows = (
        StudentSemester.objects.filter(
            session=semester.session,
            term=semester.term,
            outcome__in=ON_THE_LIST,
            student__status=Student.Status.ACTIVE,
        )
        .select_related("student__user")
        .order_by("student__user__full_name")
    )
    return [
        {
            "rowId": row.pk,
            "matric": row.student.matric_no,
            "name": row.student.user.full_name,
            "programme": row.student.programme,
            "intake": intake_label(row.student.intake_semester),
            "avatarText": _initials(row.student.user.full_name),
            "avatarBg": _avatar_bg(row.student.matric_no),
            "outcome": row.outcome,
        }
        for row in rows
    ]


def _move_rows(semester):
    rows = []
    for student in not_on_semester(semester)[0]:
        registry = _registry_or_none(student)
        rows.append(
            {
                "matric": student.matric_no,
                "name": student.user.full_name,
                "programme": student.programme,
                "intake": intake_label(student.intake_semester),
                "avatarText": _initials(student.user.full_name),
                "avatarBg": _avatar_bg(student.matric_no),
                "current": (registry.current_semester if registry else "") or student.intake_semester,
            }
        )
    return rows


def _attention():
    """Students who have reached one of UM's limits. The Faculty decides what happens."""
    rules = rules_by_programme()
    students = (
        Student.objects.filter(status__in=[Student.Status.ACTIVE, Student.Status.DEFERRED])
        .select_related("user", "registry")
        .prefetch_related("semesters")
        .order_by("user__full_name")
    )
    rows = []
    for student in students:
        warnings = limit_warnings(progress_of(student, rules, rows_of(student), _registry_or_none(student)))
        if warnings:
            rows.append({
                "matric": student.matric_no,
                "name": student.user.full_name,
                "programme": student.programme,
                "intake": intake_label(student.intake_semester),
                "avatarText": _initials(student.user.full_name),
                "avatarBg": _avatar_bg(student.matric_no),
                "warnings": warnings,
            })
    return rows


def _usual_semester(rows):
    """The semester most of these students are on, shown as where they are moving from."""
    counts = Counter(read_semester(row["current"]) for row in rows)
    counts.pop(None, None)
    return counts.most_common(1)[0][0].label if counts else ""


class MoveStudentsSerializer(serializers.Serializer):
    semesterId = serializers.IntegerField()
    matrics = serializers.ListField(child=serializers.CharField(max_length=64), allow_empty=False, max_length=5000)


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def semester_move_view(request):
    """Office: who is on the active semester, and put on anyone who isn't yet.

    Activating a semester already moves everyone. This is for anyone who arrived
    after that, or came back from leave at a Special Semester. Only the active semester can
    be used, and a student has one row per semester, so running this twice changes
    nothing. Anyone whose intake is later is skipped.
    """
    _require_office_admin(request)
    portal, semester = _active_semester()
    if semester is None:
        if request.method == "POST":
            return Response(
                {"error": "There is no active semester. Set one in Academic Semesters first."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response({"semester": None, "waiting": 0, "notStarted": 0, "lastMove": None})
    if request.method == "GET":
        payload = _move_payload(portal, semester)
        if request.query_params.get("summary") != "1":
            rows = _move_rows(semester)
            payload.update(
                students=rows,
                movingFrom=_usual_semester(rows),
                onSemester=_on_semester_rows(semester),
                onLeave=StudentSemester.objects.filter(
                    session=semester.session, term=semester.term, outcome__in=LEAVE_OUTCOMES,
                ).count(),
                attention=_attention(),
            )
        return Response(payload)

    serializer = MoveStudentsSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    if data["semesterId"] != portal.pk:
        return Response(
            {"error": f"The active semester is now {semester.label}. Reload the page and check the list again."},
            status=status.HTTP_409_CONFLICT,
        )
    from academics.services import SemesterConflict

    try:
        return _move_students(portal, semester, data["matrics"], request.user)
    except SemesterConflict as exc:
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)


def _move_students(portal, semester, matrics, actor):
    from academics.services import SemesterConflict, lock_academic_semesters
    from appointments.rp_rollover import release_completed_rp2_appointments

    wanted = {matric.strip().casefold(): matric.strip() for matric in matrics if matric.strip()}
    with transaction.atomic():
        portal = lock_academic_semesters([portal.pk]).get(portal.pk)
        if not portal or not portal.is_active or from_parts(portal.academic_session, portal.term) != semester:
            raise SemesterConflict("The active semester changed. Reload the page and check the list again.")
        first_update = not StudentSemesterMove.objects.filter(session=semester.session, term=semester.term).exists()
        back = settle_leaves(semester, actor=actor) if first_update else []
        active = list(Student.objects.filter(status=Student.Status.ACTIVE).select_for_update().order_by("pk"))
        on_it = set(on_semester(semester).values_list("student_id", flat=True))
        if semester.is_special:
            on_it.update(back)
        waiting = [student for student in active if student.pk not in on_it and not starts_later(student, semester)]
        moving = [student for student in waiting if student.matric_no.casefold() in wanted]
        known = {student.matric_no.casefold() for student in active}
        put_on_semester(moving, semester, outcome=StudentSemester.Outcome.STUDIED, actor=actor)
        release_completed_rp2_appointments(portal, actor=actor, moved_ids={student.pk for student in moving})
        left_out = len(waiting) - len(moving)
        StudentSemesterMove.objects.create(
            session=semester.session,
            term=semester.term,
            moved_count=len(moving),
            left_out_count=left_out,
            back_from_leave_count=len(back),
            moved_by=actor,
        )
    return Response(
        {
            "semester": semester.label,
            "moved": len(moving),
            "leftOut": left_out,
            "notActive": [matric for key, matric in wanted.items() if key not in known],
        }
    )
