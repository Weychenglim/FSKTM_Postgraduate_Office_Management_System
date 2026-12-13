"""Cross-workflow regressions for the same student, period and official role."""
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

from django.contrib.auth.models import Permission
from django.test import override_settings
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APITestCase

from accounts.models import ProjectRegistration, StudentCompletion, StudentSemester
from appointments.models import PanelAppointment, SupervisorAppointment
from dashboard.reconciliation import _detect_marks_issues, allowed_resolutions
from . import test_period_targeting as fixtures
from .closure_preview import period_closure_preview, semester_closure_preview
from .models import EvaluationTask, MarkEntry
from .services import ensure_period_tasks, reconcile_evaluation_task
from .test_write_helpers import with_version


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class AssignmentIntegrityTests(APITestCase):
    user = fixtures.PeriodTargetingTests.user
    lecturer = fixtures.PeriodTargetingTests.lecturer
    profile = fixtures.PeriodTargetingTests.profile
    payload = fixtures.PeriodTargetingTests.payload
    period = fixtures.PeriodTargetingTests.period
    publish = fixtures.PeriodTargetingTests.publish

    def setUp(self):
        fixtures.PeriodTargetingTests.setUp(self)
        self.office.user_permissions.add(Permission.objects.get(
            content_type__app_label='marks', codename='change_markentry'))
        self.student_profile = self.profile('Integrity1')

    def start(self, role='PANEL', **values):
        period = self.period(evaluatorRoles=[role], **values)
        self.publish(period)
        ensure_period_tasks(period)
        return period.tasks.get()

    def submit(self, task):
        self.client.force_authenticate(task.evaluator)
        result = self.client.post(f'/api/marks/tasks/{task.pk}/submit/', with_version(task, {
            'submissionId': str(uuid4()),
            'scores': [{'componentId': self.rubric.components.get().pk, 'marksAwarded': 70}],
        }), format='json')
        self.client.force_authenticate(self.office)
        return result.status_code

    def rename_student(self):
        user = self.student_profile.student
        user.full_name = 'Zara Idris'
        user.save(update_fields=['full_name'])

    def test_corrected_name_agrees_across_current_records_and_exports(self):
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        self.rename_student()
        preview = self.client.get(f'/api/marks/periods/{task.period_id}/recipient-preview/').data
        report = self.client.get('/api/dashboard/reports/', {'semester': 'all'}).data
        record = self.client.get('/api/marks/').data[0]
        detail = self.client.get(f'/api/marks/records/MRK-{task.pk:05d}/').data
        response = self.client.post('/api/marks/export/', {
            'recordIds': [record['id']], 'scope': 'One selected assignment',
        }, format='json')
        book = load_workbook(BytesIO(response.content))
        for source, name in {
            'preview': preview['recipients'][0]['studentName'],
            'supervisor': self.client.get('/api/appointments/supervisor/').data[0]['studentName'],
            'panel': self.client.get('/api/appointments/panel/').data[0]['studentName'],
            'marks': record['studentName'],
            'detail': detail['student']['name'],
            'summary sheet': book['Summary']['B7'].value,
            'programme sheet': book['Other programmes']['C7'].value,
            **{key + ' report': report[key]['records'][0]['studentName']
               for key in ('marks', 'supervisor', 'panel')},
        }.items():
            with self.subTest(source=source):
                self.assertEqual(name, 'Zara Idris')
        self.assertEqual(record['studentInitials'], 'ZI')
        self.student_profile.refresh_from_db()
        self.assertEqual(self.student_profile.student_name, 'Integrity1')

    def test_corrected_name_in_evaluator_queue_and_dashboard(self):
        self.start()
        self.rename_student()
        self.client.force_authenticate(self.panel)
        row = self.client.get('/api/marks/my-evaluation-tasks/').data[0]
        tasks = self.client.get('/api/dashboard/tasks/').data['tasks']
        self.assertIn('Marks entry: Zara Idris', [task['name'] for task in tasks])
        self.assertEqual((row['studentName'], row['initials']), ('Zara Idris', 'ZI'))

    def test_name_sorted_queues_follow_the_corrected_name(self):
        task = self.start()
        self.rename_student()
        self.profile('Mira')
        ensure_period_tasks(task.period)
        report = self.client.get('/api/dashboard/reports/').data
        self.assertEqual([row['studentName'] for row in report['marks']['records']], ['Mira', 'Zara Idris'])
        for actor, path in (
            (self.office, '/api/marks/'),
            (self.office, '/api/marks/evaluation-tasks/'),
            (self.panel, '/api/marks/my-evaluation-tasks/'),
            (self.panel, '/api/appointments/panel/assignments/'),
        ):
            with self.subTest(path=path):
                self.client.force_authenticate(actor)
                rows = self.client.get(path).data
                self.assertEqual([row['studentName'] for row in rows], ['Mira', 'Zara Idris'])

    def test_excluded_student_without_research_profile_keeps_account_name(self):
        profile = self.profile('MissingProfile', appointed=False)
        StudentSemester.objects.filter(student_id=profile.student_id).delete()
        user = profile.student
        user.full_name = 'Zara Idris'
        user.save(update_fields=['full_name'])
        profile.delete()
        period = self.period()
        preview = self.client.get(f'/api/marks/periods/{period.pk}/recipient-preview/').data
        self.assertEqual(preview['exclusions'][0]['studentName'], user.full_name)

    def test_assignment_search_and_sort_use_displayed_name_including_unlinked_profiles(self):
        task = self.start()
        self.rename_student()
        legacy = self.profile('Legacy', linked=False, appointed=False)
        url = '/api/marks/assignment-options/'
        params = {'kind': 'students', 'period_id': task.period_id}

        def names(query):
            data = self.client.get(url, {**params, 'q': query}).data
            return [row['studentName'] for row in data['results']]

        self.assertEqual(names('zara'), ['Zara Idris'])
        self.assertEqual(names('Legacy'), [legacy.student_name])
        self.assertEqual(names(''), ['Legacy', 'Zara Idris'])
        self.assertEqual([row['studentName'] for row in self.client.get(url).data['students']], names(''))

    def assert_handover_locked(self, role, appointment_model, field):
        task = self.start(role)
        self.assertEqual(self.submit(task), 200)
        url = f'/api/marks/records/MRK-{task.pk:05d}/'
        version = self.client.get(url).data['officeActions']['version']
        appointment = appointment_model.objects.get()
        appointment.status = 'ENDED'
        appointment.end_outcome = 'REPLACED'
        appointment.save()
        # A fresh approved appointment takes over the same role.
        if role == 'PANEL':
            source = appointment.recommendation
            source.recommended_member = self.backup
            source.pk = None
            source.save()
            appointment.recommendation = source
        else:
            source = appointment.application
            source.proposed_supervisor = self.backup
            source.pk = None
            source.save()
            appointment.application = source
        appointment.pk = None
        appointment.status = 'ACTIVE'
        appointment.end_outcome = ''
        setattr(appointment, field, self.backup)
        appointment.save()
        response = self.client.post(url + 'reopen/', {
            'expectedVersion': version, 'reason': 'Review after handover',
        }, format='json')
        self.assertEqual(response.status_code, 409)
        actions = self.client.get(url).data['officeActions']
        self.assertFalse(actions['canReopen'])
        self.assertTrue(actions['canCorrect'])
        self.assertEqual(ensure_period_tasks(task.period)['total'], 0)
        self.assertEqual(MarkEntry.objects.get().status, 'SUBMITTED')

    def test_panel_handover_cannot_reopen_old_submission(self):
        self.assert_handover_locked('PANEL', PanelAppointment, 'panel_member')

    def test_supervisor_handover_cannot_reopen_old_submission(self):
        self.assert_handover_locked('SUPERVISOR', SupervisorAppointment, 'supervisor')

    def test_replaced_evaluator_cannot_submit_a_stale_active_task(self):
        task = self.start()
        PanelAppointment.objects.update(status='ENDED', end_outcome='REPLACED')
        self.assertEqual(self.submit(task), 409)
        self.assertFalse(MarkEntry.objects.exists())
        self.client.force_authenticate(self.panel)
        self.assertEqual(self.client.get('/api/marks/my-evaluation-tasks/').data, [])
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['assignedMarkTasks'], 0)

    def test_different_roles_remain_independent_and_current_owner_can_reopen(self):
        period = self.period(evaluatorRoles=['SUPERVISOR', 'PANEL'])
        self.publish(period)
        ensure_period_tasks(period)
        panel = period.tasks.get(evaluator_role='PANEL')
        self.assertEqual(self.submit(panel), 200)
        self.assertEqual(self.submit(period.tasks.get(evaluator_role='SUPERVISOR')), 200)
        self.assertFalse(_detect_marks_issues())
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 2)
        url = f'/api/marks/records/MRK-{panel.pk:05d}/'
        actions = self.client.get(url).data['officeActions']
        self.assertTrue(actions['canReopen'])
        result = self.client.post(url + 'reopen/', {
            'expectedVersion': actions['version'], 'reason': 'Return to current evaluator',
        }, format='json')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.submit(panel), 200)
        self.assertEqual(MarkEntry.objects.filter(status='SUBMITTED').count(), 2)
        self.assertEqual(semester_closure_preview(self.semester)['totals']['submitted'], 2)

    def test_existing_submission_prevents_a_second_final_even_on_another_task(self):
        task = self.start()
        old = EvaluationTask.objects.create(period=task.period, profile=task.profile,
            evaluator=self.backup, evaluator_role='PANEL', lifecycle_status='RETIRED')
        MarkEntry.objects.create(task=old, status='SUBMITTED')
        self.assertEqual(self.submit(task), 409)
        self.assertEqual(MarkEntry.objects.count(), 1)

    def test_conflicting_submissions_preserved_but_excluded_from_completion(self):
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        other = EvaluationTask.objects.create(period=task.period, profile=task.profile,
            evaluator=self.backup, evaluator_role='PANEL')
        MarkEntry.objects.create(task=other, status='SUBMITTED', total_mark=85)
        issues = [i for i in _detect_marks_issues() if i.issue_type == 'MARKS_DUPLICATE_SUBMISSION']
        self.assertEqual(len(issues), 1)
        self.assertCountEqual(issues[0].current_state['taskIds'], [task.pk, other.pk])
        self.assertEqual(allowed_resolutions(issues[0]), [])
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 0)
        self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 0)
        records = self.client.get('/api/marks/').data
        self.assertEqual({r['status'] for r in records}, {'Review Required'})
        self.assertTrue(all(r['submissionConflict'] for r in records))
        detail = self.client.get(f'/api/marks/records/MRK-{task.pk:05d}/').data
        self.assertTrue(detail['submissionConflict'])
        self.assertFalse(detail['officeActions']['canReopen'])
        self.assertFalse(detail['officeActions']['canCorrect'])
        self.assertEqual(self.client.post(f'/api/marks/records/MRK-{task.pk:05d}/correct/', {
            'expectedVersion': detail['officeActions']['version'], 'reason': 'Unresolved references',
            'scores': [{'componentId': self.rubric.components.get().pk, 'marksAwarded': '73.00'}],
        }, format='json').status_code, 409)
        self.assertFalse(detail['stageReviewRequired'])
        response = self.client.post('/api/marks/export/', {
            'recordIds': [f'MRK-{task.pk:05d}'], 'scope': 'One selected assignment',
        }, format='json')
        book = load_workbook(BytesIO(response.content))
        self.assertEqual(book['Summary']['H7'].value, 'Review Required')
        self.assertEqual(book['Other programmes']['K7'].value, 'Review Required')
        self.assertEqual(MarkEntry.objects.filter(status='SUBMITTED').count(), 2)
        for preview in (period_closure_preview(task.period), semester_closure_preview(self.semester)):
            with self.subTest(period=preview.get('periodId')):
                self.assertEqual(preview['totals']['submitted'], 0)
                self.assertEqual(preview['periods'][0]['submitted'], 0)
                self.assertEqual(preview['disputedAssignments'], 1)
                self.assertEqual(preview['totals']['unfinished'], 0)
        marks = self.client.get('/api/dashboard/progress/Integrity1/').data['marks']
        self.assertIsNone(marks['completionRate'])
        self.assertEqual({row['status'] for row in marks['tasks']}, {'REVIEW_REQUIRED'})

    def test_explicit_authority_decision_requires_permission_and_preserves_both_scores(self):
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        other = EvaluationTask.objects.create(period=task.period, profile=task.profile,
            evaluator=self.backup, evaluator_role='PANEL', lifecycle_status='RETIRED')
        entry = MarkEntry.objects.create(task=other, status='SUBMITTED', total_mark=85)
        issue = next(i for i in _detect_marks_issues() if i.issue_type == 'MARKS_DUPLICATE_SUBMISSION')
        url = f'/api/dashboard/reconciliation/issues/{issue.issue_id}/'
        decision = {'expectedFingerprint': issue.fingerprint, 'reason': 'Coordinator decision ABC-1',
                    'resolution': {'action': 'SELECT_OFFICIAL_MARK', 'taskId': other.pk}}
        self.office.user_permissions.clear()
        self.assertEqual(self.client.get(url + 'preview/').data['allowedResolutions'], [])
        self.assertEqual(self.client.post(url + 'apply/', decision, format='json').status_code, 409)
        self.office.user_permissions.add(Permission.objects.get(content_type__app_label='marks', codename='change_markentry'))
        preview = self.client.get(url + 'preview/').data
        self.assertEqual({r['taskId'] for r in preview['allowedResolutions']}, {task.pk, other.pk})
        self.assertEqual(self.client.post(url + 'apply/', {**decision, 'resolution': {
            'action': 'SELECT_OFFICIAL_MARK', 'taskId': 999999}}, format='json').status_code, 400)
        entry.comments = 'Late correction'
        entry.save()
        self.assertEqual(self.client.post(url + 'apply/', decision, format='json').status_code, 409)
        decision['expectedFingerprint'] = self.client.get(url + 'preview/').data['issue']['fingerprint']
        result = self.client.post(url + 'apply/', decision, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertTrue(result.data['resolved'])
        self.assertEqual(self.client.post(url + 'apply/', decision, format='json').status_code, 409)
        self.assertEqual(MarkEntry.objects.get(status='SUBMITTED').pk, entry.pk)
        saved = MarkEntry.objects.get(task=task)
        self.assertEqual((saved.status, saved.total_mark), ('SUPERSEDED', 70))
        self.assertEqual(saved.scores.count(), 1)
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 1)
        self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 1)
        self.assertEqual({r['status'] for r in self.client.get('/api/marks/').data}, {'Submitted', 'Superseded'})
        self.assertEqual(ensure_period_tasks(task.period)['total'], 0)
        exported = self.client.post('/api/marks/export/', {'recordIds': [f'MRK-{t.pk:05d}' for t in [task, other]],
            'scope': 'Reviewed records'}, format='json')
        book = load_workbook(BytesIO(exported.content))
        self.assertEqual(book['Summary']['G7'].value, '1 / 1')
        self.assertEqual(book['Other programmes'].max_row, 7)
        self.assertEqual(book['Outstanding'].max_row, 6)
        for preview in (period_closure_preview(task.period), semester_closure_preview(self.semester)):
            with self.subTest(period=preview.get('periodId')):
                self.assertEqual(preview['totals']['submitted'], 1)
                self.assertEqual(preview['periods'][0]['submitted'], 1)
                self.assertEqual(preview['disputedAssignments'], 0)
                self.assertFalse(preview['requiresAcknowledgement'])
        marks = self.client.get('/api/dashboard/progress/Integrity1/').data['marks']
        self.assertEqual((marks['summaryStatus'], marks['completionRate']), ('SUBMITTED', 100))
        official = next(row for row in marks['tasks'] if row['taskId'] == str(other.pk))
        self.assertEqual((official['status'], official['taskLifecycleStatus']), ('SUBMITTED', 'RETIRED'))

    def test_stage_mismatch_can_be_set_aside_while_keeping_read_only_history(self):
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        ProjectRegistration.objects.filter(student_id=task.profile.student_id).update(stage='P2')
        issue = next(i for i in _detect_marks_issues() if i.issue_type == 'MARKS_STAGE_REVIEW')
        url = f'/api/dashboard/reconciliation/issues/{issue.issue_id}/'
        response = self.client.post(url+'apply/', {'expectedFingerprint': issue.fingerprint,
            'reason': 'Coordinator verified the student was registered for RP2',
            'resolution': {'action': 'SET_ASIDE_SUBMISSION'}}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data['resolved'])
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 0)
        self.assertEqual(MarkEntry.objects.get().status, 'SUPERSEDED')
        self.client.force_authenticate(task.evaluator)
        history = self.client.get('/api/marks/my-submitted-evaluations/').data
        self.assertEqual(len(history), 1)
        self.assertTrue(history[0]['superseded'])
        self.assertFalse(history[0]['canEdit'])
        self.assertEqual(history[0]['totalMark'], '70.00')

    def test_submitted_hold_can_be_confirmed_only_after_registration_matches(self):
        from .models import EvaluationTaskLifecycleAudit
        from .stage_corrections import stage_review_pending
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        EvaluationTaskLifecycleAudit.objects.create(task=task, actor=self.office, action='STAGE_REVIEW', reason='Change')
        issue = next(i for i in _detect_marks_issues() if i.issue_type == 'MARKS_STAGE_REVIEW')
        url = f'/api/dashboard/reconciliation/issues/{issue.issue_id}/'
        preview = self.client.get(url+'preview/').data
        self.assertEqual([r['action'] for r in preview['allowedResolutions']], ['CONFIRM_SUBMITTED_STAGE'])
        decision = {'expectedFingerprint': issue.fingerprint, 'reason': 'Confirmed by Coordinator',
                    'resolution': {'action': 'CONFIRM_SUBMITTED_STAGE'}}
        registration = ProjectRegistration.objects.filter(student_id=task.profile.student_id)
        registration.update(stage='P2')
        self.assertEqual(self.client.post(url+'apply/', decision, format='json').status_code, 409)
        registration.update(stage='P1')
        self.assertEqual(self.client.post(url+'apply/', decision, format='json').status_code, 200)
        self.assertFalse(stage_review_pending(task))
        self.assertEqual(MarkEntry.objects.get().status, 'SUBMITTED')

    def finish_studies(self):
        return StudentCompletion.objects.create(student_id=self.student_profile.student_id,
            last_session=self.semester.academic_session, last_term=self.semester.term)

    def test_inactive_student_account_excluded_from_generation_until_reactivation(self):
        user = self.student_profile.student
        user.is_active = False
        user.save(update_fields=['is_active'])
        period = self.period(evaluatorRoles=['SUPERVISOR', 'PANEL'])
        self.publish(period)
        ensure_period_tasks(period)
        self.assertFalse(period.tasks.exists())
        self.assertFalse(_detect_marks_issues())
        user.is_active = True
        user.save(update_fields=['is_active'])
        ensure_period_tasks(period)
        self.assertCountEqual(period.tasks.values_list('evaluator_role', flat=True), ['SUPERVISOR', 'PANEL'])

    def test_waiting_for_senate_blocks_generation_for_both_roles_until_return(self):
        completion = self.finish_studies()
        period = self.period(evaluatorRoles=['SUPERVISOR', 'PANEL'])
        self.publish(period)
        ensure_period_tasks(period)
        self.assertFalse(period.tasks.exists())
        self.assertFalse(_detect_marks_issues())
        completion.delete()
        ensure_period_tasks(period)
        self.assertCountEqual(period.tasks.values_list('evaluator_role', flat=True), ['SUPERVISOR', 'PANEL'])

    def test_waiting_for_senate_does_not_allow_reopening_a_final_result(self):
        task = self.start()
        self.assertEqual(self.submit(task), 200)
        self.finish_studies()
        detail = self.client.get(f'/api/marks/records/MRK-{task.pk:05d}/').data
        self.assertFalse(detail['officeActions']['canReopen'])
        self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 1)
        self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 1)
        self.assertFalse(_detect_marks_issues())

    def test_inactive_account_with_an_existing_task_requires_review(self):
        task = self.start()
        user = self.student_profile.student
        user.is_active = False
        user.save(update_fields=['is_active'])
        self.assertEqual(self.submit(task), 409)
        issue, = _detect_marks_issues()
        self.assertEqual(issue.repairability, 'REVIEW_REQUIRED')
        self.assertIn('account', issue.summary)
        self.assertFalse(allowed_resolutions(issue))
        self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 0)

    def test_unfinished_work_with_completion_is_review_only(self):
        task = self.start()
        self.finish_studies()
        self.assertEqual(self.submit(task), 409)
        self.client.force_authenticate(self.panel)
        self.assertEqual(self.client.get('/api/marks/my-evaluation-tasks/').data, [])
        self.client.force_authenticate(self.office)
        self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 0)
        issue, = _detect_marks_issues()
        self.assertEqual(issue.repairability, 'REVIEW_REQUIRED')
        self.assertFalse(issue.suggestion)
        self.assertFalse(allowed_resolutions(issue))
        response = self.client.post('/api/marks/export/', {
            'recordIds': [f'MRK-{task.pk:05d}'], 'scope': 'Eligibility review',
        }, format='json')
        summary = load_workbook(BytesIO(response.content))['Summary']
        self.assertEqual(summary['G7'].value, '0 / 0')
        self.assertEqual(summary['H7'].value, 'Review Required')

    def test_leave_then_withdrawal_releases_load_and_preserves_final_marks(self):
        from academics.capacity import capacity_workload_counts
        period = self.period(evaluatorRoles=['SUPERVISOR', 'PANEL'])
        self.publish(period)
        ensure_period_tasks(period)
        final = period.tasks.get(evaluator_role='PANEL')
        self.assertEqual(self.submit(final), 200)
        draft = period.tasks.get(evaluator_role='SUPERVISOR')
        MarkEntry.objects.create(task=draft, status='DRAFT', comments='Keep the original draft')
        for action, expected in [('LEAVE', 'PAUSED'), ('WITHDRAW', 'RETIRED')]:
            payload = {'action': action, 'reason': 'Office confirmed status'}
            if action == 'LEAVE':
                payload['outcome'] = 'LEAVE_MEDICAL'
            response = self.client.post('/api/registry/students/Integrity1/status-action/', payload, format='json')
            self.assertEqual(response.status_code, 200, response.data)
            draft.refresh_from_db()
            self.assertEqual(draft.lifecycle_status, expected)
            self.assertEqual(draft.mark_entry.comments, 'Keep the original draft')
            self.assertEqual(MarkEntry.objects.get(task=final).status, 'SUBMITTED')
            counts = capacity_workload_counts([self.supervisor.pk, self.panel.pk])
            load = 1 if action == 'LEAVE' else 0
            self.assertEqual(counts['supervisorLoad'].get(self.supervisor.pk, 0), load)
            self.assertEqual(counts['panelLoad'].get(self.panel.pk, 0), load)
            self.assertEqual(self.client.get('/api/dashboard/summary/').data['submittedMarkEntries'], 1)
            self.assertEqual(self.client.get('/api/dashboard/reports/').data['marks']['total'], 1)
            self.assertFalse(_detect_marks_issues())
        # A time conflict is still worth reviewing even after withdrawal.
        MarkEntry.objects.filter(task=final).update(submitted_at=timezone.now())
        self.assertEqual([issue.issue_type for issue in _detect_marks_issues()], ['MARKS_STAGE_REVIEW'])

    def test_active_status_alone_does_not_enable_appointment_decisions(self):
        from appointments.co_supervision import can_nominate
        from appointments.serializers import PanelRecommendationSerializer, SupervisorApplicationSerializer
        from appointments.supervisor_replacement import ReplacementConflict, initiate_replacement
        self.client.force_authenticate(self.supervisor)
        url = '/api/appointments/panel/eligible-supervisees/'
        self.assertEqual(len(self.client.get(url).data), 1)
        completion = self.finish_studies()
        for conflict in ['waiting', 'leave']:
            with self.subTest(conflict=conflict):
                if conflict == 'leave':
                    completion.delete()
                    StudentSemester.objects.update(outcome='LEAVE_MEDICAL')
                self.assertEqual(self.client.get(url).data, [])
                primary = SupervisorAppointment.objects.get(status='ACTIVE')
                panel = PanelAppointment.objects.get(status='ACTIVE')
                self.assertFalse(SupervisorApplicationSerializer().get_participantEligible(primary.application))
                self.assertFalse(PanelRecommendationSerializer().get_participantEligible(panel.recommendation))
                self.assertFalse(can_nominate(self.supervisor, primary.student))
                with self.assertRaises(ReplacementConflict):
                    initiate_replacement(appointment_id=primary.pk, actor=self.office,
                        proposed_supervisor_id=self.backup.lecturer.staff_no, reason='Requested change')

    def test_pending_requests_return_to_dashboard_after_registry_correction(self):
        from appointments.models import PanelRecommendation, SupervisorApplication
        from dashboard.actions import _panel_actions, _supervisor_actions
        SupervisorApplication.objects.create(student_id=self.student_profile.student_id,
            proposed_supervisor=self.backup, research_title='New title', research_abstract='Research',
            status='SUBMITTED_TO_SUPERVISOR')
        PanelRecommendation.objects.create(profile=self.student_profile, supervisor=self.supervisor,
            recommended_member=self.backup, status='SUBMITTED_TO_PANEL')
        completion = self.finish_studies()
        now = timezone.now()
        self.assertFalse(_supervisor_actions(self.backup, now))
        self.assertFalse(_panel_actions(self.backup, now))
        summary = self.client.get('/api/dashboard/summary/').data
        self.assertEqual(summary['pendingSupervisorRequests'], 0)
        self.assertEqual(summary['pendingPanelReviews'], 0)
        completion.delete()
        self.assertEqual(len(_supervisor_actions(self.backup, now)), 1)
        self.assertEqual(len(_panel_actions(self.backup, now)), 1)
        summary = self.client.get('/api/dashboard/summary/').data
        self.assertEqual(summary['pendingSupervisorRequests'], 1)
        self.assertEqual(summary['pendingPanelReviews'], 1)

    def test_leave_end_restores_the_original_draft_and_lecturer_queue(self):
        task = self.start()
        entry = MarkEntry.objects.create(task=task, status='DRAFT', comments='Retain me')
        url = '/api/registry/students/Integrity1/status-action/'
        for action in [{'action': 'LEAVE', 'outcome': 'LEAVE_MEDICAL'}, {'action': 'END_LEAVE'}]:
            response = self.client.post(url, {**action, 'reason': 'Medical review'}, format='json')
            self.assertEqual(response.status_code, 200)
            task.refresh_from_db()
            if action['action'] == 'LEAVE':
                self.assertEqual(task.lifecycle_status, 'PAUSED')
                self.assertFalse(_detect_marks_issues())
        self.assertEqual(task.lifecycle_status, 'ACTIVE')
        self.assertEqual(task.mark_entry.pk, entry.pk)
        self.assertEqual(task.mark_entry.comments, 'Retain me')
        self.client.force_authenticate(self.panel)
        rows = self.client.get('/api/marks/my-evaluation-tasks/').data
        self.assertEqual([row['id'] for row in rows], [task.pk])

    def test_scheduled_work_is_valid_but_cannot_be_submitted(self):
        task = self.start(opensAt=(timezone.now() + timedelta(days=1)).isoformat())
        self.assertFalse(_detect_marks_issues())
        url = '/api/registry/students/Integrity1/status-action/'
        for action in [{'action': 'LEAVE', 'outcome': 'LEAVE_MEDICAL'}, {'action': 'END_LEAVE'}]:
            response = self.client.post(url, {**action, 'reason': 'Medical review'}, format='json')
            self.assertEqual(response.status_code, 200)
        task.refresh_from_db()
        self.assertEqual(task.lifecycle_status, 'ACTIVE')
        reconcile_evaluation_task(task_id=task.pk, action='PAUSED', actor=self.office, reason='Legacy pause')
        self.assertEqual(_detect_marks_issues()[0].suggestion['action'], 'RESUME_MARKS_TASK')
        reconcile_evaluation_task(task_id=task.pk, action='RESUMED', actor=self.office, reason='Verified')
        self.assertFalse(_detect_marks_issues())
        self.assertEqual(self.submit(task), 409)

    def test_rechecked_gap_links_to_period_generation_only_when_that_assignment_is_missing(self):
        period = self.period(evaluatorRoles=['PANEL'])
        self.publish(period)
        student = self.student_profile.student_id
        StudentSemester.objects.filter(student_id=student).delete()
        issue = next(i for i in _detect_marks_issues() if i.issue_type == 'MARKS_ASSIGNMENT_GAP')
        StudentSemester.objects.create(student_id=student, session=self.semester.academic_session, term=self.semester.term)
        url = f'/api/dashboard/reconciliation/issues/{issue.issue_id}/preview/'
        response = self.client.get(url)
        self.assertEqual(response.status_code, 404)
        follow = response.data.get('followUp')
        self.assertIsNotNone(follow)
        self.assertEqual(follow['issueId'], f'MARKS_TASKS_MISSING.EVALUATION_PERIOD.{period.pk}')
        self.assertFalse(period.tasks.exists())
        self.profile('Another')
        ProjectRegistration.objects.filter(student_id=student).update(stage='P2')
        self.assertIsNone(self.client.get(url).data.get('followUp'))

    def test_review_missing_registry_evidence_separately_from_generatable_tasks(self):
        missing = self.profile('NoSemester')
        outside = self.profile('OtherProgramme', 'Programme B')
        StudentSemester.objects.filter(student_id__in=[missing.student_id, outside.student_id]).delete()
        self.profile('NoAppointment', appointed=False)
        wrong_stage = self.profile('OtherStage')
        ProjectRegistration.objects.filter(student_id=wrong_stage.student_id).update(stage='P2')
        self.profile('NoProfile', appointed=False).delete()
        period = self.period(evaluatorRoles=['PANEL'], programmeScope='SELECTED', programmes=['Programme A'])
        self.publish(period)
        issues = _detect_marks_issues()
        review = [i for i in issues if i.issue_type == 'MARKS_ASSIGNMENT_GAP']
        self.assertCountEqual([(i.student_id, i.current_state['reason']) for i in review],
            [('NoSemester', 'NO_SEMESTER_ROW'), ('NoAppointment', 'MISSING_PANEL_APPOINTMENT'),
             ('NoProfile', 'MISSING_RESEARCH_PROFILE')])
        self.assertTrue(all(not allowed_resolutions(i) for i in review))
        preview = self.client.get(f'/api/dashboard/reconciliation/issues/{review[0].issue_id}/preview/')
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.data['allowedResolutions'], [])
        missing_tasks = next(i for i in issues if i.issue_type == 'MARKS_TASKS_MISSING')
        self.assertEqual(missing_tasks.current_state['missingCount'], 1)
        self.assertFalse(EvaluationTask.objects.exists())
        ensure_period_tasks(period)
        self.assertEqual(period.tasks.get().profile, self.student_profile)
        self.assertEqual(len(_detect_marks_issues()), 3)
