import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StageRow } from '../services/registrySemestersApi';
import { APP_ROUTES, routeForNotificationTarget } from '../constants/routes';
import { changeSummary, confirmText, correctionLine, firstChip, marksLine, questionText, rowNote, rowsFor, STAGE_LABEL, stageCard, stageChips, stageChoices, touchesMarks } from './projectStages';
import { validCourseCode } from './registrySemesters';
import { correctionLabel } from '../context/stageCorrections';

const row = (change: Partial<StageRow>): StageRow => ({
  matric: 'M1', name: 'Student', programme: 'MASTER OF DATA SCIENCE (COURSEWORK)', intake: '', avatarText: 'S', avatarBg: '',
  shown: 'NOT_STARTED', reason: '', noSupervisor: false, requestWaiting: false, notAnswered: false, setByCoordinator: false,
  correctionRequested: false, correctionNote: '', ...change,
});

const rows = [
  row({ matric: 'A', shown: 'P1', noSupervisor: true }),
  row({ matric: 'B', shown: 'P1' }),
  row({ matric: 'C', shown: 'P2' }),
  row({ matric: 'D', shown: 'NOT_STARTED', notAnswered: true, reason: 'NOT_ANSWERED' }),
  row({ matric: 'E', shown: 'NOT_CONFIRMED', reason: 'BREAK_AFTER_P1' }),
  row({ matric: 'F', shown: 'COMPLETED' }),
];

const counts = Object.fromEntries(stageChips(rows).map(chip => [chip.value, chip.count]));
assert.deepEqual(counts, { noSupervisor: 1, notAnswered: 1, needsLook: 1, P1: 2, P2: 1, NOT_STARTED: 1, COMPLETED: 1 });
assert.deepEqual(stageChips([row({ shown: 'P2' })]).map(chip => chip.value), ['P1', 'P2', 'NOT_STARTED', 'COMPLETED']);
assert.equal(firstChip(rows), 'noSupervisor');
assert.equal(firstChip([row({ shown: 'P2' })]), 'P1');
assert.deepEqual(rowsFor(rows, 'P1').map(item => item.matric), ['A', 'B']);
assert.deepEqual(rowsFor(rows, 'needsLook').map(item => item.matric), ['E']);
assert.equal(STAGE_LABEL.P1, 'RP1');
assert.equal(STAGE_LABEL.NOT_CONFIRMED, 'Needs review');

assert.equal(rowNote(row({ shown: 'NOT_CONFIRMED', reason: 'BREAK_AFTER_P1' })), 'Break after RP1');
assert.equal(rowNote(row({ shown: 'NOT_CONFIRMED', reason: 'NO_SEMESTER_ROW' })), 'No semester on record');
assert.equal(rowNote(row({ shown: 'P1', noSupervisor: true })), 'No supervisor request');
assert.equal(rowNote(row({ shown: 'P1', noSupervisor: true, requestWaiting: true })), 'Supervisor request waiting');
assert.equal(rowNote(row({ shown: 'P2', setByCoordinator: true })), 'Set by a coordinator');
assert.equal(rowNote(row({ shown: 'P2' })), null);

assert.deepEqual(stageChoices([row({})]).map(choice => choice.value), ['P1', 'P2', 'NONE']);
assert.deepEqual(stageChoices([row({ setByCoordinator: true })]).map(choice => choice.value), ['P1', 'P2', 'NONE', 'AUTO']);
assert.deepEqual(stageChoices([row({ setByCoordinator: true }), row({})]).map(choice => choice.value), ['P1', 'P2', 'NONE']);
assert.deepEqual(stageChoices([]).map(choice => choice.value), ['P1', 'P2', 'NONE']);

assert.equal(touchesMarks(null), false);
assert.equal(touchesMarks({ notStarted: 0, draft: 0, submitted: 0, token: '' }), false);
assert.equal(touchesMarks({ notStarted: 0, draft: 1, submitted: 0, token: 't' }), true);
assert.equal(marksLine({ notStarted: 1, draft: 2, submitted: 0, token: 't' }), 'Marks records: 1 not started, 2 in draft, 0 submitted.');
assert.equal(changeSummary({ changed: ['A', 'B'], leftOut: [] }), '2 students changed.');
assert.equal(changeSummary({ changed: [], leftOut: [{ matric: 'A', name: 'A', why: 'x' }] }), 'Nothing changed.');
assert.equal(changeSummary({ changed: ['A'], leftOut: [] }, true), "Student's answer kept for 1 student.");

// Correction requests
const asked = row({ matric: 'G', shown: 'P1', correctionRequested: true, correctionNote: 'Clicked the wrong one' });
assert.equal(firstChip([...rows, asked]), 'correction', 'Correction requests open first');
assert.equal(stageChips([...rows, asked])[0].label, 'Correction requested');
assert.ok(!stageChips(rows).some(chip => chip.value === 'correction'), 'The chip only shows when someone asked');
assert.equal(rowNote(asked), 'Correction requested: "Clicked the wrong one"');
assert.equal(rowNote(row({ correctionRequested: true, noSupervisor: true })), 'Correction requested');
assert.deepEqual(stageChoices([asked]).map(choice => choice.value), ['P1', 'P2', 'NONE', 'KEEP']);
assert.deepEqual(stageChoices([asked, row({})]).map(choice => choice.value), ['P1', 'P2', 'NONE']);
assert.equal(correctionLine(null), 'Only your programme coordinator can change this record.');
assert.equal(correctionLine('REQUESTED'), 'Your programme coordinator will review your correction request.');
assert.equal(correctionLine('KEPT'), 'Your programme coordinator reviewed your request and kept this record.');
assert.equal(
  routeForNotificationTarget({ targetModule: 'REGISTRY', recordType: 'PROJECT_STAGE', recordId: 'M1' }),
  APP_ROUTES.registryProjectStages,
);
assert.equal(routeForNotificationTarget({ targetModule: 'REGISTRY' }), APP_ROUTES.registry);

assert.equal(
  questionText('WQD7025', 'Data Science Research Project', 'Semester I 2026/2027'),
  'Have you registered for WQD7025 Data Science Research Project in MAYA for Semester I 2026/2027?',
);
assert.equal(questionText('', '', ''), 'Have you registered for your Research Project course in MAYA for this semester?');
const unanswered = { semester: 'Semester I 2026/2027', code: 'WQE7023', name: 'Research Project', answer: null, canChange: true, correction: null } as const;
assert.deepEqual(stageCard(unanswered), {
  asking: true,
  value: 'Not confirmed',
  badge: 'Action required',
  badgeTone: 'warning',
  detail: 'Have you registered for WQE7023 Research Project in MAYA for Semester I 2026/2027?',
  note: '',
});
assert.deepEqual(stageCard({ ...unanswered, answer: 'YES', canChange: false }), {
  asking: false,
  value: 'Registered',
  badge: 'Semester I 2026/2027',
  badgeTone: 'success',
  detail: 'WQE7023 Research Project',
  note: 'Only your programme coordinator can change this record.',
});
assert.deepEqual(stageCard({ ...unanswered, answer: 'NO', canChange: false, correction: 'REQUESTED' }), {
  asking: false,
  value: 'Not registered',
  badge: 'Correction requested',
  badgeTone: 'warning',
  detail: 'WQE7023 Research Project',
  note: 'Your programme coordinator will review your correction request.',
});
assert.equal(stageCard({ ...unanswered, code: '', name: '', semester: '', answer: 'YES', canChange: false }).detail, 'Research Project');
assert.equal(stageCard({ ...unanswered, semester: '', answer: 'NO', canChange: false }).badge, 'this semester');
assert.equal(stageCard({ ...unanswered, canChange: false }).value, 'Not registered');
assert.equal(confirmText('YES', 'WQD7025', ''), 'You have registered for WQD7025 in MAYA.');
assert.equal(confirmText('NO', 'WQD7025', ''), 'You have not registered for the Research Project this semester.');

assert.ok(validCourseCode('WQD7025'));
assert.ok(validCourseCode(' wqf7023 '));
assert.ok(!validCourseCode('7025'));
assert.ok(!validCourseCode('WQD70251'));

const app = readFileSync(resolve('src/App.tsx'), 'utf8');
const registry = readFileSync(resolve('src/components/StudentRegistry.tsx'), 'utf8');
const record = readFileSync(resolve('src/components/StudentRecordPage.tsx'), 'utf8');
const dashboard = readFileSync(resolve('src/components/StudentDashboard.tsx'), 'utf8');
const api = readFileSync(resolve('src/services/registrySemestersApi.ts'), 'utf8');
const page = readFileSync(resolve('src/components/ProjectStages.tsx'), 'utf8');
assert.match(app, /currentUser\.role === 'Office Staff\/Admin' \|\| currentUser\.role === 'Programme Coordinator' \? <ProjectStages \/>/);
assert.match(app, /showProjectStages=\{currentUser\.role === 'Programme Coordinator'\}/);
assert.match(registry, /\{showProjectStages && \(\s*<PortalButton onClick=\{\(\) => navigate\(APP_ROUTES\.registryProjectStages\)\}/);
assert.match(dashboard, /<ProjectStageQuestion question=/);
assert.ok(dashboard.indexOf('{stageAsking && stageCardNode}') < dashboard.indexOf('<DashboardTimeline'), 'an unanswered question sits above the timeline');
assert.ok(dashboard.indexOf('{question && !stageAsking && stageCardNode}') > dashboard.indexOf('<DashboardTimeline'), 'a confirmed record sits with the appointment cards');
assert.match(api, /\/project-stages\/change\//);
assert.match(api, /\/project-stages\/mine\//);
assert.ok(!api.includes('confirmProjectStages'), 'the old confirm call is still there');
assert.match(page, /data\.canChange \? \(\s*<PersonTickRow/);

// The same Change on the Student Record, and the coordinator's red number
const card = readFileSync(resolve('src/components/StudentProjectStageCard.tsx'), 'utf8');
const dialog = readFileSync(resolve('src/components/ProjectStageChangeDialog.tsx'), 'utf8');
assert.match(page, /<ProjectStageChangeDialog/);
assert.match(card, /<ProjectStageChangeDialog/);
assert.match(card, /getProjectStages\(null, matric\)/);
assert.match(card, /data\.canChange && <PortalButton size="sm" onClick=\{\(\) => setChanging\(true\)\}>Change<\/PortalButton>/);
assert.match(card, /<h2 className="section-label">RP Registration<\/h2>/);
assert.match(page, /<RecordPage title="RP Registration"/);
assert.match(registry, /RP Registration\r?\n/);
assert.match(registry, /\{ label: 'RP Registration', onSelect: \(\) => navigate\(APP_ROUTES\.registryProjectStages\) \}/);
assert.match(dialog, /`Change \$\{single\.name\}'s RP registration`/);
for (const source of [page, card, dialog, registry, record]) {
  assert.ok(!/['">]Project stages/.test(source), 'the old "Project stages" name is still shown');
}
assert.match(record, /\{showProjectStages && <StudentProjectStageCard key=\{`stage:\$\{student\.id\}`\} matric=\{student\.id\} \/>\}/);
assert.match(registry, /<StudentRecordPage[\s\S]{0,300}showProjectStages=\{showProjectStages\}/);
assert.match(registry, /\{projectStageAlerts > 0 && \(/);
assert.match(dialog, /keepProjectStageAnswers\(semesterId/);
assert.match(api, /\/project-stages\/waiting\//);
assert.match(api, /\.then\(stagesChanged\)/);
assert.match(app, /useStageCorrections\(currentUser\?\.role === 'Programme Coordinator'/);
assert.match(app, /\[SIDEBAR_ITEMS\.REGISTRY\]: \{ count: stageCorrections, label: correctionLabel\(stageCorrections\) \}/);
assert.match(app, /projectStageAlerts=\{stageCorrections\}/);
assert.equal(correctionLabel(1), '1 correction request');
assert.equal(correctionLabel(3), '3 correction requests');

console.log('Project stage checks passed.');
