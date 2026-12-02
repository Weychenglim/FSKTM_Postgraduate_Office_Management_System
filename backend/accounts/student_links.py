"""What a student record links to besides its appointments and marks (FR-12,
UC05): files, letters and announcements. Letters are for the office only.
Supervisor, panel and marks come from the progress dossier."""
from django.utils.timezone import localtime
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from announcements.models import Notification
from documents.access import visible_documents
from letters.models import GeneratedLetter

from .models import User
from .registry_views import _find_readable_student

LATEST = 5


def _date(moment):
    return localtime(moment).date().isoformat() if moment else None


def _letters(student):
    letters = GeneratedLetter.objects.filter(student=student).order_by("-created_at", "-pk")
    return {
        "total": letters.count(),
        "latest": [
            {
                "id": letter.pk,
                "name": letter.template_name,
                "reference": letter.reference_number or "",
                "status": letter.status,
                "date": _date(letter.decided_at or letter.created_at),
            }
            for letter in letters[:LATEST]
        ],
    }


def _announcements(student):
    received = Notification.objects.filter(recipient=student.user, is_announcement=True).order_by("-created_at", "-pk")
    return {
        "total": received.count(),
        "latest": [{"title": row.title, "date": _date(row.created_at)} for row in received[:LATEST]],
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def student_links_view(request, matric_no):
    student, error = _find_readable_student(request, matric_no)
    if error:
        return error
    office = request.user.role == User.Role.OFFICE_ADMIN
    return Response({
        "files": visible_documents(request.user).filter(students=student, archived_at__isnull=True).distinct().count(),
        "announcements": _announcements(student),
        "letters": _letters(student) if office else None,
    })
