"""Lecturer-owned availability restrictions, using the shared capacity lifecycle."""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.models import Lecturer, User

from .capacity import CapacityConflict
from .capacity_services import (
    CapacityLifecycleConflict,
    cancel_availability_window,
    create_availability_window,
)
from .models import AcademicSemester, LecturerAvailabilityWindow
from .services import lock_academic_semesters
from .serializers import (
    CapacityReasonSerializer,
    StrictCapacitySerializer,
    availability_payload,
    semester_payload,
)
from .views import (
    _capacity_conflict_response,
    _capacity_page_response,
    _capacity_validation_response,
    _capacity_window_queryset,
    _concurrent_capacity_response,
    _paginate_capacity_queryset,
)


class LiteralConfirmationField(serializers.BooleanField):
    def to_internal_value(self, data):
        if data is not True:
            raise serializers.ValidationError("Explicit confirmation is required.")
        return True


class MyAvailabilityWriteSerializer(StrictCapacitySerializer):
    semesterId = serializers.IntegerField(min_value=1)
    role = serializers.ChoiceField(choices=LecturerAvailabilityWindow.Role.choices)
    startsOn = serializers.DateField()
    endsOn = serializers.DateField()
    reason = serializers.CharField(allow_blank=False)
    confirmed = LiteralConfirmationField()


class MyAvailabilityCancelSerializer(CapacityReasonSerializer):
    confirmed = LiteralConfirmationField()


def _own_lecturer(user):
    if user.role != User.Role.LECTURER or not user.is_active:
        raise PermissionDenied("Only Lecturers can manage their own availability.")
    lecturer = (
        Lecturer.objects.select_related("user", "supervisor", "panel")
        .filter(user_id=user.pk)
        .first()
    )
    if lecturer is None:
        raise PermissionDenied("A Lecturer profile is required.")
    return lecturer


def _planning_semesters(semesters):
    lifecycle = AcademicSemester.Lifecycle
    today = timezone.localdate()
    current = next(
        (row for row in semesters if row.lifecycle_status == lifecycle.ACTIVE), None
    )
    choices = [current] if current is not None and current.is_active else []
    # An archived copy does not stand in for the same term's live replacement.
    live_terms = {
        (row.academic_session, row.term)
        for row in semesters if row.lifecycle_status != lifecycle.ARCHIVED
    }
    upcoming = min(
        (
            row for row in semesters
            if row.ends_on >= today
            and (
                row.starts_on > current.ends_on if current is not None
                else row.starts_on >= today or row.lifecycle_status == lifecycle.DRAFT
            )
            and (
                row.lifecycle_status != lifecycle.ARCHIVED
                or (row.academic_session, row.term) not in live_terms
            )
        ),
        key=lambda row: (row.starts_on, row.pk),
        default=None,
    )
    if upcoming is not None and upcoming.lifecycle_status == lifecycle.DRAFT:
        choices.append(upcoming)
    return choices


def _selected_semester(semesters, choices, query_params):
    if "semesterId" in query_params:
        try:
            semester_id = int(query_params["semesterId"])
        except (TypeError, ValueError):
            raise Http404("Academic semester not found.")
        semester = next((item for item in semesters if item.pk == semester_id), None)
        if semester is None:
            raise Http404("Academic semester not found.")
        return semester
    return choices[0] if choices else None


def _restriction_payload(window):
    semester = window.academic_semester
    payload = availability_payload(window)
    return {
        **payload,
        "semesterLabel": semester.label,
        "semesterLifecycleStatus": semester.lifecycle_status,
        "isEffective": semester.is_active and payload["isEffective"],
    }


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def my_availability_view(request):
    lecturer = _own_lecturer(request.user)
    if request.method == "GET":
        semesters = list(AcademicSemester.objects.all())
        choices = _planning_semesters(semesters)
        all_history = request.query_params.get("history") == "1"
        semester = None if all_history else _selected_semester(
            semesters, choices, request.query_params
        )
        roles = [
            role
            for role, profile in (
                (LecturerAvailabilityWindow.Role.SUPERVISOR, "supervisor"),
                (LecturerAvailabilityWindow.Role.PANEL, "panel"),
            )
            if hasattr(lecturer, profile)
        ]
        windows = _capacity_window_queryset().filter(lecturer=lecturer)
        if not all_history:
            windows = windows.filter(academic_semester=semester)
        windows = windows.order_by("-starts_on", "-pk")
        windows, pagination = _paginate_capacity_queryset(request, windows)
        return _capacity_page_response(
            {
                "semesters": [semester_payload(item) for item in choices],
                "semesterId": semester.pk if semester else None,
                "restrictions": [_restriction_payload(window) for window in windows],
                "roles": roles,
                "canManage": bool(
                    semester in choices
                    and lecturer.lifecycle_status == Lecturer.Lifecycle.ACTIVE
                    and roles
                ),
                "pagination": pagination,
            },
            pagination,
        )

    serializer = MyAvailabilityWriteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        with transaction.atomic():
            semesters = lock_academic_semesters()
            semester = semesters.get(data["semesterId"])
            if semester is None:
                raise Http404("Academic semester not found.")
            if semester not in _planning_semesters(semesters.values()):
                raise CapacityLifecycleConflict(
                    "Restrictions can only be added to the current semester or the next eligible draft."
                )
            window = create_availability_window(
                semester=semester,
                lecturer=lecturer,
                role=data["role"],
                starts_on=data["startsOn"],
                ends_on=data["endsOn"],
                actor=request.user,
                reason=data["reason"],
            )
    except (CapacityLifecycleConflict, CapacityConflict) as exc:
        return _capacity_conflict_response(exc)
    except IntegrityError as exc:
        return _concurrent_capacity_response(exc)
    except DjangoValidationError as exc:
        return _capacity_validation_response(exc)
    return Response(
        _restriction_payload(
            get_object_or_404(_capacity_window_queryset(), pk=window.pk)
        ),
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def cancel_my_availability_view(request, pk):
    lecturer = _own_lecturer(request.user)
    window = get_object_or_404(_capacity_window_queryset(), pk=pk, lecturer=lecturer)
    serializer = MyAvailabilityCancelSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        cancelled = cancel_availability_window(
            window, actor=request.user, reason=serializer.validated_data["reason"]
        )
    except (CapacityLifecycleConflict, CapacityConflict) as exc:
        return _capacity_conflict_response(exc)
    except IntegrityError as exc:
        return _concurrent_capacity_response(exc)
    except DjangoValidationError as exc:
        return _capacity_validation_response(exc)
    return Response(
        _restriction_payload(
            get_object_or_404(_capacity_window_queryset(), pk=cancelled.pk)
        )
    )
