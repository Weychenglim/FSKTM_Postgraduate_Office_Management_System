"""Graduating students from Student Registry. Office only."""
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .graduation import check_student, correct_graduation, graduate, last_semesters, overview
from .models import Student
from .participant_lifecycle import ParticipantLifecycleConflict
from .registry_views import _find_student, _require_office_admin, to_record
from .semesters import from_parts

MAX_LIST = 2000


def _matric_list(**kwargs):
    return serializers.ListField(child=serializers.CharField(max_length=64), max_length=MAX_LIST, **kwargs)


def _reason_field():
    return serializers.CharField(max_length=1000, trim_whitespace=True)


class GraduateSerializer(serializers.Serializer):
    matrics = _matric_list(allow_empty=False)
    earlyApproved = _matric_list(required=False, default=list)
    lastSession = serializers.CharField(max_length=9)
    lastTerm = serializers.CharField(max_length=16)


class CorrectSerializer(serializers.Serializer):
    matric = serializers.CharField(max_length=64)
    reason = _reason_field()


def _valid(serializer_class, request):
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def _semester_choice(portal):
    return {"session": portal.academic_session, "term": portal.term, "label": portal.label}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def graduation_view(request):
    """Who can be marked as graduated."""
    _require_office_admin(request)
    return Response({**overview(), "lastSemesters": [_semester_choice(row) for row in last_semesters()]})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def graduation_graduate_view(request):
    _require_office_admin(request)
    data = _valid(GraduateSerializer, request)
    last = from_parts(data["lastSession"], data["lastTerm"])
    allowed = [from_parts(row.academic_session, row.term) for row in last_semesters()]
    if last is None or last not in allowed:
        return Response({"error": "Choose the semester they finished on."}, status=status.HTTP_400_BAD_REQUEST)
    return Response(graduate(data["matrics"], last=last, actor=request.user, early_approved=data["earlyApproved"]))


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def graduation_correct_view(request):
    _require_office_admin(request)
    data = _valid(CorrectSerializer, request)
    try:
        student = correct_graduation(data["matric"], actor=request.user, reason=data["reason"])
    except Student.DoesNotExist:
        return Response({"error": "Student not found."}, status=status.HTTP_404_NOT_FOUND)
    except ParticipantLifecycleConflict as exc:
        return Response({"error": str(exc)}, status=status.HTTP_409_CONFLICT)
    return Response(to_record(student))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def student_graduation_check_view(request, matric_no):
    """The same check for one student, shown on the Student Record."""
    _require_office_admin(request)
    student, error = _find_student(matric_no)
    if error:
        return error
    if student.status != Student.Status.ACTIVE:
        return Response({"error": f"Their status is {student.get_status_display()}."}, status=status.HTTP_409_CONFLICT)
    return Response({**check_student(student), "lastSemesters": [_semester_choice(row) for row in last_semesters()]})
