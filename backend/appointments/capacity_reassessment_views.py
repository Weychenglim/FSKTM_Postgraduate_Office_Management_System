from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from accounts.db_errors import lost_race
from . import capacity_reassessment as service

class StaffReader(BasePermission):
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        try:
            service.require_reader(request.user)
            return True
        except service.ReassessmentForbidden:
            return False

class FilterInput(serializers.Serializer):
    studentId = serializers.IntegerField(min_value=1, required=False)

def perform(action):
    try:
        return Response(action())
    except service.ReassessmentForbidden as exc:
        return Response({'error': str(exc)}, status=403)
    except service.ReassessmentConflict as exc:
        return Response({'error': str(exc)}, status=409)
    except IntegrityError as exc:
        if not lost_race(exc):
            raise
        return Response({'error': 'The record changed; refresh before retrying.'}, status=409)
    except ObjectDoesNotExist:
        return Response({'error': 'Appointment request was not found.'}, status=404)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)

@api_view(['GET'])
@permission_classes([StaffReader])
def collection(request):
    data = FilterInput(data=request.query_params)
    data.is_valid(raise_exception=True)
    return perform(lambda: service.collection(request.user, data.validated_data.get('studentId')))

@api_view(['POST'])
@permission_classes([StaffReader])
def decision(request, kind, pk, action):
    if action not in ('authorize', 'revoke'):
        return Response({'error': 'Unknown reassessment action.'}, status=404)
    if not service.office(request.user):
        return Response({'error': 'Only Office Staff/Admin may manage capacity reassessments.'}, status=403)
    return Response({'error': 'Capacity reassessment is retired. Pending requests expire at semester close.'}, status=409)
