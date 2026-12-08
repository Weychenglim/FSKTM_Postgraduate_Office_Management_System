import assert from 'node:assert/strict';

import {
  formatProgressStatus,
  resolveStudentProgressRecordRoute,
  visibleProgressTabs,
} from './studentProgress';
import {
  APP_ROUTES,
  routeForStudentRecord,
} from '../constants/routes';
import type { StudentProgressDossier } from '../types';

assert.equal(
  routeForStudentRecord('DOSSIER / 001'),
  '/registry/students/DOSSIER%20%2F%20001',
);
assert.equal(formatProgressStatus('FACULTY_PROCESSING'), 'Faculty Processing');
assert.equal(formatProgressStatus(null), '-');

assert.equal(
  resolveStudentProgressRecordRoute({
    targetModule: 'SUPERVISOR_APPOINTMENTS',
    recordType: 'SUPERVISOR_APPLICATION',
    recordId: '17',
  }),
  '/supervisor-appointments/17',
);
assert.equal(
  resolveStudentProgressRecordRoute({
    targetModule: 'PANEL_APPOINTMENTS',
    recordType: 'PANEL_RECOMMENDATION',
    recordId: null,
  }),
  APP_ROUTES.panelAppointments,
);
assert.equal(
  resolveStudentProgressRecordRoute({
    targetModule: 'MARKS',
    recordType: 'MARK_TASK',
    recordId: '9',
  }),
  '/marks/tasks/9',
);

const supervisor = { targetModule: 'SUPERVISOR_APPOINTMENTS', recordType: 'SUPERVISOR_APPLICATION', recordId: '17' };
const panel = { targetModule: 'PANEL_APPOINTMENTS', recordType: 'PANEL_RECOMMENDATION', recordId: '31' };
const marks = { targetModule: 'MARKS', recordType: 'MARK_TASK', taskId: '9' };

assert.equal(resolveStudentProgressRecordRoute(supervisor, true), '/supervisor-appointments/request-17');
assert.equal(resolveStudentProgressRecordRoute(panel, true), '/panel-appointments/records/recommendation-31');
assert.equal(
  resolveStudentProgressRecordRoute({ ...panel, appointment: { appointmentId: 52 } }, true),
  '/panel-appointments/records/appointment-52',
);
assert.equal(resolveStudentProgressRecordRoute(panel), '/panel-appointments/recommendations/31');
assert.equal(resolveStudentProgressRecordRoute(marks, true), '/marks/records/MRK-00009');
assert.equal(resolveStudentProgressRecordRoute(marks), '/marks/tasks/9');
assert.equal(resolveStudentProgressRecordRoute({ ...marks, taskId: 'not-a-task' }, true), APP_ROUTES.marks);

const sections = [
  'SUPERVISOR',
  'PANEL',
  'TIMELINE',
] satisfies StudentProgressDossier['visibleSections'];
assert.deepEqual(
  visibleProgressTabs(sections),
  ['SUPERVISOR', 'PANEL', 'TIMELINE'],
);
assert.deepEqual(
  visibleProgressTabs(sections, 'PUBLIC'),
  ['SUPERVISOR', 'PANEL', 'TIMELINE'],
  'Student records open on the first authorised history section without repeating the dashboard overview',
);
assert.deepEqual(visibleProgressTabs(['MARKS'], 'PUBLIC'), [],
  'Students must not see evaluation sections even if a stale response includes Marks');
assert.deepEqual(visibleProgressTabs(['SUPERVISOR', 'MARKS', 'TIMELINE'], 'PUBLIC'),
  ['SUPERVISOR', 'TIMELINE']);
assert.deepEqual(visibleProgressTabs(['MARKS'], 'INTERNAL'), ['MARKS'],
  'Authorised staff keep Marks tracking');
assert.deepEqual(visibleProgressTabs([], 'PUBLIC'), []);
assert.deepEqual(visibleProgressTabs([], 'INTERNAL'), []);

console.log('studentProgress tests passed');
