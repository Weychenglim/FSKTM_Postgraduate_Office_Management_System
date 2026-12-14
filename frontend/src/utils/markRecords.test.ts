import type { EvaluationRecipientPreview, MarkRecord, MarkRecordPeriod } from '../types';
import assert from 'node:assert/strict';
import { buildLecturerMarkProgress, lecturerTaskCounts } from './markLecturerProgress';
import { filterMarkRecordsByStatusTab, getMarkRecordSummary, getOperationalMarkRecords, getMarkMonitoringSemesterLabel, submittedTotal } from './markRecords';

const records: MarkRecord[] = [
  {
    id: 'MRK-00001',
    studentId: 'S001',
    studentName: 'Submitted Student',
    studentInitials: 'SS',
    researchTitle: 'Submitted research',
    panelMember: 'Dr. Marker',
    semester: 'Sem 1 2025/2026',
    programme: 'MASTER OF COMPUTER SCIENCE (COURSEWORK)',
    totalMark: '88.00',
    status: 'Submitted',
    submittedDate: '10 Jun 2026',
  },
  {
    id: 'MRK-00002',
    studentId: 'S002',
    studentName: 'Draft Student',
    studentInitials: 'DS',
    researchTitle: 'Draft research',
    panelMember: 'Dr. Marker',
    semester: 'Sem 1 2025/2026',
    programme: 'MASTER OF COMPUTER SCIENCE (COURSEWORK)',
    totalMark: 'Draft',
    status: 'Draft',
    submittedDate: '-',
  },
  {
    id: 'MRK-00003',
    studentId: 'S003',
    studentName: 'Pending Student',
    studentInitials: 'PS',
    researchTitle: 'Pending research',
    panelMember: 'Dr. Marker',
    semester: 'Sem 1 2025/2026',
    programme: 'MASTER OF COMPUTER SCIENCE (COURSEWORK)',
    totalMark: null,
    status: 'Not Started',
    submittedDate: '-',
  },
  {
    id: 'MRK-00004',
    studentId: 'S004',
    studentName: 'Overdue Student',
    studentInitials: 'OS',
    researchTitle: 'Overdue research',
    panelMember: 'Dr. Marker',
    semester: 'Sem 1 2025/2026',
    programme: 'MASTER OF COMPUTER SCIENCE (COURSEWORK)',
    totalMark: null,
    status: 'Overdue',
    submittedDate: '-',
  },
];

const summary = getMarkRecordSummary(records);
const adjudicated = getMarkRecordSummary([
  {...records[0], taskLifecycleStatus:'RETIRED', countsTowardsCompletion:true},
  {...records[0], taskLifecycleStatus:'RETIRED', status:'Superseded', countsTowardsCompletion:false},
]);
assert.equal(adjudicated.submitted, 1);
assert.equal(adjudicated.total, 1);

assert.equal(getMarkMonitoringSemesterLabel(records), 'Sem 1 2025/2026');
assert.equal(getMarkMonitoringSemesterLabel([...records, { ...records[0], semester: 'Semester I 2026/2027' }]), 'Multiple semesters (2)');
assert.equal(getMarkMonitoringSemesterLabel([]), 'No active evaluation tasks');
assert.equal(getMarkMonitoringSemesterLabel([...records, { ...records[0], semester: 'Historical', taskLifecycleStatus: 'RETIRED' }]), 'Sem 1 2025/2026');

if (summary.total !== 4) throw new Error(`Expected total 4, got ${summary.total}`);
if (summary.submitted !== 1) throw new Error(`Expected submitted 1, got ${summary.submitted}`);
if (summary.draft !== 1) throw new Error(`Expected draft 1, got ${summary.draft}`);
if (summary.notStarted !== 1) throw new Error(`Expected notStarted 1, got ${summary.notStarted}`);
if (summary.overdue !== 1) throw new Error(`Expected overdue 1, got ${summary.overdue}`);
if (summary.incomplete !== 3) throw new Error(`Expected incomplete 3, got ${summary.incomplete}`);

const draftRecords = filterMarkRecordsByStatusTab(records, 'Draft Saved');
if (draftRecords.length !== 1 || draftRecords[0].id !== 'MRK-00002') {
  throw new Error('Draft Saved tab should include only Draft records.');
}

const allRecords = filterMarkRecordsByStatusTab(records, 'All Records');
if (allRecords.length !== records.length) {
  throw new Error('All Records tab should not filter records.');
}

console.log('markRecords tests passed');

const historical = [
  { ...records[1], id: 'RETIRED-DRAFT', taskLifecycleStatus: 'RETIRED' as const },
  { ...records[3], id: 'PAUSED-OVERDUE', taskLifecycleStatus: 'PAUSED' as const },
];
assert.deepEqual(getMarkRecordSummary([...records, ...historical]), summary,
  'Retired drafts and paused overdue tasks must not increase operational totals or completion denominators.');
assert.equal(filterMarkRecordsByStatusTab([...records,...historical], 'All Records').length, 6,
  'Authorized history must still retain retired and paused rows.');
assert.deepEqual(getOperationalMarkRecords([...historical,...records]), records,
  'Operational previews exclude history rows even when those rows are most recent.');
assert.deepEqual(getOperationalMarkRecords(historical), []);
const explicitActive = { ...records[0], taskLifecycleStatus: 'ACTIVE' as const };
assert.deepEqual(getOperationalMarkRecords([...historical, explicitActive]), [explicitActive],
  'Explicitly active submitted records remain in operational monitoring.');
assert.deepEqual(getMarkRecordSummary(historical), { total: 0, submitted: 0, draft: 0, notStarted: 0, overdue: 0, incomplete: 0 });
assert.deepEqual(filterMarkRecordsByStatusTab([...records, ...historical], 'Overdue'), [records[3]]);
const heldSubmission = { ...explicitActive, stageReviewRequired: true };
assert.deepEqual(filterMarkRecordsByStatusTab([heldSubmission, records[1]], 'Review Required'), [heldSubmission]);
assert.deepEqual(filterMarkRecordsByStatusTab([heldSubmission], 'Submitted'), [heldSubmission]);
console.log('Retired and paused Marks operational exclusion passed');

const period: MarkRecordPeriod = { id: 1, name: 'RP1 marking', semester: records[0].semester,
  assessment: 'P1', lifecycleStatus: 'CLOSED', effectiveStatus: 'CLOSED' };
const lecturerTasks = buildLecturerMarkProgress([period], [
  { ...heldSubmission, periodId: period.id },
  { ...historical[0], periodId: period.id, stageReviewRequired: false },
], [])[0].periods.get(period.id)!.tasks;
const conflicts = buildLecturerMarkProgress([period], [
  { ...explicitActive, periodId: period.id, status: 'Review Required', submissionConflict: true },
], [])[0].periods.get(period.id)!.tasks;
assert.deepEqual([...conflicts.values()].map(task => [task.status, task.countsTowardsProgress]),
  [['Conflicting submissions', false]]);
assert.deepEqual([...lecturerTasks.values()].map(task => [task.recordId, task.status]), [
  [heldSubmission.id, 'Stage review'], [historical[0].id, 'Retired'],
]);
assert.equal(lecturerTaskCounts([...lecturerTasks.values()]).review, 1);
assert.equal(lecturerTaskCounts([...lecturerTasks.values()]).total, 1);

const openPeriod: MarkRecordPeriod = { ...period, lifecycleStatus: 'PUBLISHED', effectiveStatus: 'OPEN' };
const roles = ['SUPERVISOR', 'PANEL'] as const;
const retainedRecords = roles.map(role => ({
  ...explicitActive, id: `retained-${role}`, periodId: openPeriod.id, evaluatorRole: role, evaluatorId: 20,
}));
const handoverPreview: EvaluationRecipientPreview = {
  periodId: openPeriod.id,
  generatedAt: '2026-12-07T01:00:00Z',
  recipients: roles.map(role => ({
    studentId: 1, matricNo: explicitActive.studentId, studentName: explicitActive.studentName,
    programme: explicitActive.programme, evaluatorId: 30, evaluatorName: 'Incoming evaluator',
    evaluatorRole: role, taskStatus: 'ALREADY_SUBMITTED',
  })),
  totals: { students: 1, supervisor: 1, panel: 1, total: 2, existing: 2, new: 0 },
  missingAppointments: { supervisor: 0, panel: 0 },
};
const handoverProgress = buildLecturerMarkProgress([openPeriod], retainedRecords, [handoverPreview]);
assert.deepEqual(handoverProgress.map(lecturer => lecturer.id), ['20'],
  'An already marked role remains with the original evaluator and creates no stage review for the replacement.');
assert.deepEqual(records.slice(0, 3).map(submittedTotal), ['88.00', null, null]);

const retainedTasks = [...handoverProgress[0].periods.get(openPeriod.id)!.tasks.values()];
assert.deepEqual(retainedTasks.map(task => [task.role, task.status]), [
  ['SUPERVISOR', 'Submitted'], ['PANEL', 'Submitted'],
]);
const blockedRecipient: EvaluationRecipientPreview['recipients'][number] = {
  ...handoverPreview.recipients[0], studentId: 2, matricNo: 'S002', taskStatus: 'BLOCKED',
};
const withBlocked = buildLecturerMarkProgress([openPeriod], retainedRecords, [
  { ...handoverPreview, recipients: [...handoverPreview.recipients, blockedRecipient] },
]);
const incomingTasks = [...withBlocked.find(lecturer => lecturer.id === '30')!.periods.get(openPeriod.id)!.tasks.values()];
assert.deepEqual(incomingTasks.map(task => [task.studentId, task.status]), [['S002', 'Stage review']]);
