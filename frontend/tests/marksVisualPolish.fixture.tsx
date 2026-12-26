import React from 'react';
import { pickDate } from './datePickerFixture';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { MarkSubmissionMonitoring } from '../src/components/MarkSubmissionMonitoring';
import { MarksOverview } from '../src/components/MarksOverview';
import { MarkEntryPeriodConfig } from '../src/components/MarkEntryPeriodConfig';
import { RubricsManagementView } from '../src/components/RubricsManagementView';
import { EvaluationTaskAssignment } from '../src/components/EvaluationTaskAssignment';
import { MarkEntryRecords } from '../src/components/MarkEntryRecords';
import { ListState } from '../src/components/ListState';
import { OfficeMonitoringProvider } from '../src/components/OfficeMonitoringContext';
import { LecturerMarksEntry } from '../src/components/LecturerMarksEntry';
import { MarksEntryHistory } from '../src/components/MarksEntryHistory';
import { MarkEntryDetail } from '../src/components/MarkEntryDetail';
import { SubmittedMarkDetail } from '../src/components/SubmittedMarkDetail';
import { MarkEntryRecordDetail } from '../src/components/MarkEntryRecordDetail';
import { MarksCompletionWindows } from '../src/components/MarksCompletionWindows';
import type { EvaluationTask, EvaluationPeriodOption } from '../src/types';

const page = new URLSearchParams(location.search).get('page') || 'overview-empty';
let fail = page === 'overview-error' || page === 'records-error' || page === 'lecturer-error' || page === 'history-error', writes = 0;
const unknown: string[] = [], checks: string[] = [];
const periodQueries: string[] = [];
let activeTaskReads = 0, submissionReads = 0;
const component = { id: 3, code: 'research', name: 'Research quality', description: 'Clarity, evidence and research approach.', maxMarks: '100', required: true, isActive: true, displayOrder: 1, marksAwarded: '78', feedback: 'Clear research direction.' };
const rubric = { id: 1, allowedEvaluatorRoles: ['SUPERVISOR', 'PANEL'], familyCode: 'RES', name: 'Research assessment', description: 'Research evaluation criteria.', version: 1, isActive: true, isReady: true, isLocked: page === 'rubrics-locked', targetMark: '100', componentTotal: '100', components: [component] };
const totals = { total: 3, submitted: 1, incomplete: 2, overdue: 1, supervisor: 1, panel: 2 };
const period = { id: 1, name: 'Research project evaluation', semester: 'Semester I 2026/2027', semesterId: 1, semesterCode: '2026-1', rubricId: 1, rubricName: rubric.name, programmeScope: 'ALL', programmes: [], evaluatorRoles: ['SUPERVISOR', 'PANEL'], opensAt: '2026-10-01T00:00:00+08:00', closesAt: '2026-11-20T23:59:00+08:00', isOpen: true, lifecycleStatus: 'PUBLISHED', effectiveStatus: 'OPEN', taskTotals: totals, auditEvents: [] };
const archivedPeriod = { ...period, id: 2, name: 'Previous research evaluation', lifecycleStatus: 'ARCHIVED', effectiveStatus: 'ARCHIVED', isOpen: false };
const semester = { id: 1, code: '2026-1', label: period.semester, lifecycleStatus: 'ACTIVE', effectiveStatus: 'ACTIVE', startsOn: '2026-10-01', endsOn: '2027-03-31', isEffectiveActive: true, isReadOnly: false };
const task: EvaluationTask = { id: 4, studentId: 'DEMO-001', studentName: 'Fictional Student One', initials: 'FS', researchTitle: 'Explainable AI for learning support', semester: period.semester, status: 'NOT STARTED', evaluatorRole: 'SUPERVISOR', deadline: '20 Nov 2026', deadlineState: 'UPCOMING', canEdit: true, canSubmit: true, components: [{ ...component, marksAwarded: null, feedback: '' }], comments: '' };
const submitted = { ...task, id: 5, status: 'SUBMITTED' as const, totalMark: '78', submittedDate: '20 Oct 2026', submittedAt: '2026-10-20T10:00:00Z', periodId: 1, periodName: period.name, rubricName: rubric.name, rubricVersion: 1, taskLifecycleStatus: 'ACTIVE' as const, canEdit: false, canSubmit: false, components: [component], comments: 'Good progress with clear explanations.' };
const panelTask: EvaluationTask = { ...task, id: 6, evaluatorRole: 'PANEL', studentId: 'PANEL-001', studentName: 'Fictional Panel Student', status: 'DRAFT SAVED', components: [component] };
const panelSubmitted: EvaluationTask = { ...submitted, id: 7, evaluatorRole: 'PANEL', studentId: 'PANEL-002', studentName: 'Fictional Panel Submission' };
const retiredSubmission: EvaluationTask = { ...submitted, id: 20, taskLifecycleStatus: 'RETIRED', periodName: 'Earlier evaluation', submittedAt: '2025-12-31T15:30:00Z', semester: 'Semester II 2025/2026' };
const latestSubmission: EvaluationTask = { ...submitted, id: 21, taskLifecycleStatus: 'PAUSED', periodName: 'January evaluation', submittedAt: '2026-01-01T16:30:00Z' };
const submissionRows = page === 'history-empty' ? [] : page === 'history-retained' ? [retiredSubmission, latestSubmission, panelSubmitted] : page === 'lecturer-mixed' ? [submitted, panelSubmitted] : [submitted];
const lecturerTasks = page === 'lecturer-empty' ? [] : page === 'lecturer-panel-only' ? [panelTask] : page === 'lecturer-mixed' ? [task, submitted, panelTask, panelSubmitted] : [task, submitted];
const records = ['Submitted', 'Overdue', 'Not Started'].map((status, index) => ({ id: `REC-${index + 1}`, taskId: index + 1, studentId: `DEMO-00${index + 1}`, studentName: `Fictional Student ${index + 1}`, panelMember: 'Fictional Evaluator', programme: index === 2 ? 'Master of Data Science' : 'Master of Computer Science', semester: period.semester, researchTitle: task.researchTitle, totalMark: index === 0 ? '78' : null, status, submittedDate: index === 0 ? '20 Oct 2026' : null, evaluatorRole: 'PANEL', evaluatorRoleLabel: 'Panel', deadlineState: index === 1 ? 'OVERDUE' : 'UPCOMING', daysUntilDue: index === 1 ? -7 : null, taskLifecycleStatus: 'ACTIVE' }));
const detail = { recordId: 'REC-1', taskId: 4, student: { studentId: task.studentId, name: task.studentName, programme: 'Master of Computer Science', semester: task.semester, researchTitle: task.researchTitle }, evaluator: { userId: 2, name: 'Fictional Evaluator', email: 'fictional@example.invalid', staffId: 'DEMO-STAFF', department: 'Computing', role: 'SUPERVISOR', roleLabel: 'Supervisor' }, assignment: { lifecycleStatus: 'ACTIVE', assignedAt: period.opensAt, assignedBy: 'Office', pausedAt: null, pausedBy: null, pauseReason: null, retiredAt: null, retiredBy: null, retirementReason: null }, period, rubric, entry: { status: 'SUBMITTED', totalMark: '78', comments: submitted.comments, submittedAt: submitted.submittedAt, updatedAt: submitted.submittedAt, isLocked: true }, correctionHistory: [], handoverHistory: [], officeActions: { canCorrect: false, canReopen: false, version: null } };
const recordRows = records.map((row, index) => ({ ...row, semester: index === 2 ? 'Semester II 2026/2027' : row.semester, panelMember: index === 2 ? 'Fictional Evaluator Two' : row.panelMember, dueAt: index === 1 ? '2026-11-19T17:30:00Z' : null }));
const empty = page === 'overview-empty' || page === 'periods-empty' || page === 'rubrics-empty' || page === 'rubrics-create' || page === 'assignment-empty' || page === 'records-empty';
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
window.fetch = async (input, options = {}) => {
  const path = new URL(String(input), location.origin).pathname;
  if ((options.method || 'GET') !== 'GET') { writes++; throw Error('Read-only visual fixture attempted a write'); }
  if (path.endsWith('/dashboard/summary/')) return fail ? response({ detail: 'Summary unavailable.' }, 500) : response({ submittedMarkEntries: empty ? 0 : 1, incompleteMarkEntries: empty ? 0 : 2, supervisorMarkTasks: empty ? 0 : 1, panelMarkTasks: empty ? 0 : 2 });
  if (path.endsWith('/marks/periods/')) {
    if (page === 'assignment-scheduled' || page === 'assignment-no-tasks') return response([
      { ...period, id: 2, name: 'Scheduled evaluation', effectiveStatus: 'SCHEDULED', isOpen: false,
        taskTotals: page === 'assignment-scheduled'
          ? { total: 1, submitted: 1, incomplete: 0, overdue: 0, supervisor: 0, panel: 1 }
          : { total: 0, submitted: 0, incomplete: 0, overdue: 0, supervisor: 0, panel: 0 } },
      period,
    ]);
    if (page === 'records-task-header') return response([{ ...period, name: 'Test Supervisor 1', assessment: 'P1', effectiveStatus: 'CLOSED' }]);
    if(page === 'overview-error' && fail) return response({detail: 'Periods unavailable.'},500);
    const query = new URL(String(input), location.origin).search;
    periodQueries.push(query);
    if (page === 'periods-archived-only') return response(query.includes('includeArchived=true') ? [archivedPeriod] : []);
    return response(empty ? [] : [{ ...period, ...(page === 'assignment-closed' ? { effectiveStatus: 'CLOSED', isOpen: false } : {}) }, ...(page === 'periods' ? [{ ...period, id: 3, name: 'Next evaluation', lifecycleStatus: 'DRAFT', effectiveStatus: 'DRAFT' }, { ...period, id: 4, name: 'Completed evaluation', lifecycleStatus: 'CLOSED', effectiveStatus: 'CLOSED' }] : []), ...(page === 'periods-archived' && query.includes('includeArchived=true') ? [archivedPeriod] : [])]);
  }
  if (path.endsWith('/marks/periods/1/')) return response(period);
  if (path.endsWith('/marks/periods/2/')) return response(archivedPeriod);
  if (path.endsWith('/recipient-preview/')) return response({ periodId: 1, generatedAt: period.opensAt, recipients: [], totals: { students: 0, supervisor: 0, panel: 0, total: 0, existing: 0, new: 0 }, missingAppointments: { supervisor: 0, panel: 0 } });
  if (path.endsWith('/marks/periods/1/closure-preview/')) {
    const counts = { submitted: 1, notStarted: 2, draft: 0, paused: 0, activeWindows: 0, unfinished: 2 };
    return response({ previewToken: 'fictional-preview', periodId: 1, periods: [{ ...counts, periodId: 1, name: period.name }], totals: counts, requiresAcknowledgement: true });
  }
  if (path.endsWith('/marks/rubrics/')) return response(empty ? [] : [rubric]);
  if (path.endsWith('/marks/rubrics/1/')) return response(rubric);
  if (path.endsWith('/marks/programme-options/')) return response(['Master of Computer Science']);
  if (path.endsWith('/academics/semesters/')) return response([semester]);
  if (path.endsWith('/marks/evaluation-tasks/')) {
    const rows = records.map((row, i) => ({ ...row, periodId: 1, taskId: i + 1, status: i === 0 ? 'SUBMITTED' : 'GENERATED' }));
    if (page === 'assignment-scheduled') return response([
      ...rows,
      { ...rows[0], id: 'REC-4', taskId: 4, periodId: 2, studentName: 'Scheduled Student' },
      { ...rows[0], id: 'REC-5', taskId: 5, periodId: null, studentName: 'Unscoped Student' },
    ]);
    return response(empty ? [] : rows);
  }
  if (path.includes('/marks/assignment-options/')) return response({ students: [], lecturers: [], tasks: [] });
  if (path.endsWith('/marks/my-evaluation-tasks/')) { activeTaskReads++; return page === 'lecturer-error' && fail ? response({ detail: 'Assignments unavailable.' }, 500) : response(lecturerTasks); }
  if (path.endsWith('/marks/my-submitted-evaluations/')) { submissionReads++; return page === 'history-error' && fail ? response({ detail: 'Submitted evaluations unavailable.' }, 500) : response(submissionRows); }
  if (path.endsWith('/marks/records/REC-1/')) {
    if (page !== 'office-overdue-draft' && page !== 'office-extra-time-draft') return response(detail);
    const granted = page === 'office-extra-time-draft';
    const dueAt = granted ? '2026-12-01T07:30:00.000Z' : period.closesAt;
    return response({ ...detail, canGrantCompletionWindow: true, needsLateSubmissionDecision: !granted,
      effectiveDueAt: dueAt, completionWindow: granted ? { status: 'ACTIVE', deadline: dueAt } : null,
      period: { ...period, effectiveStatus: 'CLOSED', dueAt, deadlineState: granted ? 'UPCOMING' : 'OVERDUE' },
      entry: { ...detail.entry, status: 'DRAFT', submittedAt: null, isLocked: false },
    });
  }
  if (path.endsWith('/marks/') && page === 'records-task-header') return response(records.slice(0, 2).map((row, index) => ({
    ...row, periodId: 1, evaluatorId: 20, evaluatorRole: 'SUPERVISOR', stageReviewRequired: index === 1, dueAt: period.closesAt,
  })));
  if (path.endsWith('/marks/')) return page === 'records-error' && fail ? response({ detail: 'Records unavailable.' }, 500)
    : response(page === 'records-paged' ? Array.from({ length: 120 }, (_, i) => ({ ...records[i % 3], id: `PAGE-${i + 1}` })) : empty || page === 'records-monitoring-empty' ? [] : recordRows);
  unknown.push(path); throw Error(`Unexpected fixture read: ${path}`);
};

function Preview() {
  const navigate = useNavigate(), route = useLocation();
  const back = () => navigate('/marks');
  const viewRecords = (status = 'All Records') => navigate(`/marks/records?status=${encodeURIComponent(status)}`);
  let content: React.ReactNode;
  if (page.startsWith('overview')) content = <MarksOverview onViewRecords={viewRecords} />;
  else if (page.startsWith('periods')) content = <MarkEntryPeriodConfig contextSearch={page === 'periods-context' ? '?semester=1&period=1' : ''} onBack={back} onManageSemesters={() => {}} onManageTimeline={() => navigate('/dashboard/periods')} />;
  else if (page.startsWith('rubrics')) content = <RubricsManagementView onBack={back} />;
  else if (page.startsWith('assignment')) content = <EvaluationTaskAssignment onBack={back} onManageTimeline={() => navigate('/dashboard/periods')} />;
  else if (page === 'monitoring') content = <div className="marks-workspace"><MarkSubmissionMonitoring periods={[period as EvaluationPeriodOption]} onViewRecords={viewRecords} /></div>;
  else if (page.startsWith('records')) content = <MarkEntryRecords onBack={back} onViewRecordDetail={id => navigate(`/marks/records/${id}`)} onNavigateToDossier={id => navigate(`/students/${id}`)} />;
  else if (page.startsWith('lecturer')) content = <LecturerMarksEntry />;
  else if (page === 'history-retained' || page === 'history-error') content = <LecturerMarksEntry />;
  else if (page.startsWith('history')) content = <MarksEntryHistory onBack={back} onSelectRecord={() => {}} />;
  else if (page.startsWith('entry')) content = <MarkEntryDetail task={page === 'entry-readonly' ? { ...task, canEdit: false, canSubmit: false } : page === 'entry-draft-only' ? { ...task, canSubmit: false } : task} onBack={back} onSave={() => {}} onSubmit={() => {}} />;
  else if (page === 'submitted') content = <SubmittedMarkDetail task={submitted} onBack={back} />;
  else if (page === 'completion') content = <MarksCompletionWindows tasks={records.map((row, index) => ({ id: row.id, taskId: index + 1, studentId: row.studentId, studentName: row.studentName, researchTitle: row.researchTitle, semester: row.semester, panelMember: row.panelMember, evaluatorRole: 'PANEL', status: index === 0 ? 'SUBMITTED' : 'NOT_STARTED', canGrantCompletionWindow: index !== 0 }))} onChanged={async () => {}} />;
  else content = <MarkEntryRecordDetail recordId="REC-1" onBack={back} onManageDeadline={navigate} />;
  return <main style={{ padding: '24px', maxWidth: 1280, margin: 'auto', background: '#f1f5f9' }}>{content}<output hidden id="route">{route.pathname}{route.search}</output><output hidden id="route-hash">{route.hash}</output></main>;
}
const listMemory = new Map<string, unknown>();
if (page === 'records-legacy') listMemory.set('MarkEntryRecords:appliedFilters', { search: '', programme: 'All Programmes', semester: 'All Semesters', status: 'Overdue', panelMember: 'All Members' });
if (page === 'records-legacy') listMemory.set('MarkEntryRecords:currentPage', 99);
createRoot(document.getElementById('root')!).render(<ListState.Provider value={listMemory}><MemoryRouter useTransitions={false} initialEntries={[page === 'records-task-header' ? '/marks/records?view=lecturers&lecturer=20' : page === 'records-monitoring-empty' ? '/marks/records?monitor=incomplete' : page === 'history-retained' || page === 'history-error' ? '/marks/history' : '/marks']}><OfficeMonitoringProvider enabled={page === 'records-monitoring-empty'}><Preview /></OfficeMonitoringProvider></MemoryRouter></ListState.Provider>);
const pause = (ms = 25) => new Promise(resolve => setTimeout(resolve, ms));
const assert = (value: unknown, label: string) => { if (!value) throw Error(label); checks.push(label); };
const until = async (test: () => unknown) => { for (let i = 0; i < 180; i++) { if (test()) return; await pause(); } throw Error('Fixture did not settle after ' + checks.slice(-4).join(', ') + ': ' + document.body.textContent?.slice(-500)); };
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(row => row.textContent?.trim() === label);
try {
  await until(() => !!document.querySelector('#root')?.firstElementChild);
  await until(() => !document.body.textContent?.includes('Loading '));
  await pause(250);
  if (page.startsWith('lecturer')) await until(() => !!document.querySelector('#mark-entry-tasks-list-block p[role="status"], #mark-entry-tasks-list-block [role="alert"]'));
  if (page.startsWith('history')) await until(() => !!document.querySelector('#submitted-evaluation-results [role="alert"], #marks-entry-history p[role="status"]'));
  if (page.startsWith('assignment')) {
    const workspace = document.querySelector('#eval-assignment-workspace')!;
    const context = document.querySelector('#assignment-period-card');
    assert(!!context, 'assignment starts with one period context');
    const generation = document.querySelector('#assignment-controls')!;
    const results = document.querySelector('#evaluation-preview-card')!;
    assert(context!.contains(generation), 'generation shares the period card');
    assert([...workspace.children].filter(node => node.classList.contains('bg-white')).length === 2, 'assignment has only two main card surfaces');
    assert(!document.querySelector('#summary-cards-row'), 'role counts do not occupy separate summary cards');
    assert(results.getBoundingClientRect().top < (innerWidth >= 1000 ? 500 : 950), 'task management starts without a long stack of summary cards');
    const readiness = context!.querySelector<HTMLDetailsElement>('details')!;
    assert(!!readiness && !readiness.open, 'detailed readiness starts collapsed');
    readiness.querySelector('summary')!.click(); await pause();
    assert(generation.textContent?.includes('Readiness checks'), 'readiness is grouped with generation');
    assert(readiness.open && readiness.textContent?.includes('Eligible students available'), 'readiness remains available on demand');
    readiness.querySelector('summary')!.click(); await pause();
    assert(!document.querySelector('#task-actions-wrapper'), 'task controls do not float in a separate strip');
    const activity = document.querySelector<HTMLDetailsElement>('#recent-assignment-activity-panel');
    assert(!activity, 'session activity appears after a task action');
    const generate = button('Generate evaluation tasks')!;
    assert(!!generate, 'normal generation retains one primary action');
    if (empty || page === 'assignment-closed') {
      assert(generate.disabled, 'no-period generation stays disabled');
      assert(!results.querySelector('table'), 'tasks from closed periods are hidden when no period can be selected');
      assert(!results.querySelector('[data-workspace-filter-card], [aria-label="Submission counts"]'), 'no-period state omits task filters and counts');
      assert(results.textContent?.includes('No open or scheduled evaluation periods'), 'task results explain why no period can be selected');
      assert(context!.querySelector('a')?.getAttribute('href') === '/marks/config', 'no-period guidance links to configuration');
      const historyLink = results.querySelector<HTMLAnchorElement>('a[href="/marks/records"]');
      assert(historyLink?.textContent?.includes('View Mark Entry Records'), 'historical tasks have a link to Mark Entry Records');
      historyLink!.click();
      await until(() => document.querySelector('#route')?.textContent === '/marks/records');
    } else if (page === 'assignment-scheduled' || page === 'assignment-no-tasks') {
      const picker = context!.querySelector<HTMLSelectElement>('select[aria-label="Evaluation period"]')!;
      assert(picker.value === '2', 'the first eligible period is selected by default');
      assert(!generate.disabled, 'scheduled periods allow generation');
      if (page === 'assignment-no-tasks') {
        assert(!results.querySelector('table') && results.textContent?.includes('No tasks for this period yet'), 'a selected period with no tasks has a distinct empty state');
      } else {
        assert(results.querySelectorAll('tbody tr').length === 1 && results.textContent?.includes('Scheduled Student'), 'only the scheduled period task appears');
        assert(results.textContent?.includes('1 task shown'), 'the task count reflects the scheduled period');
      }
      picker.value = '1'; picker.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      assert(results.querySelectorAll('tbody tr').length === 3 && results.textContent?.includes('3 tasks shown'), 'changing periods updates the rows and counts');
    } else {
      const filterPanel = results.querySelector('[data-workspace-filter-card]')!;
      assert(!!filterPanel, 'task filters reuse the portal workspace filter panel');
      assert(parseFloat(getComputedStyle(filterPanel).paddingTop) === (innerWidth >= 640 ? 20 : 12), 'task panel matches appointment desktop/mobile padding');
      assert(parseFloat(getComputedStyle(filterPanel.querySelector('button[aria-label="Evaluator role"]')!).fontSize) === 12, 'task filter values use the shared 12px font');
      assert(parseFloat(getComputedStyle(filterPanel.querySelector('label')!).fontSize) === 14, 'task filter labels use the shared 14px label');
      assert(!!filterPanel.querySelector('button[aria-label="Evaluator role"]') && !!filterPanel.querySelector('button[aria-label="Task status"]'), 'task filters have labelled role and status fields');
      assert(!results.querySelector('[aria-label="Filter by evaluator role"]'), 'task roles do not use a separate pill filter design');
      assert(!generate.disabled, 'open periods allow generation');
      assert(results.querySelectorAll('tbody tr').length === 3, 'existing task rows remain available');
      const role = results.querySelector<HTMLSelectElement>('select[aria-label="Evaluator role"]')!;
      const status = results.querySelector<HTMLSelectElement>('select[aria-label="Task status"]')!;
      role.value = 'SUPERVISOR'; role.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      assert(role.value === 'SUPERVISOR', 'role dropdown exposes its active filter');
      assert(!results.querySelector('table') && results.textContent?.includes('No tasks match'), 'filtered empty results explain the mismatch');
      status.value = 'SUBMITTED'; status.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      button('Clear filters')!.click(); await pause();
      assert(role.value === 'ALL' && status.value === 'ALL', 'clear filters resets both role and status');
      assert(results.querySelectorAll('tbody tr').length === 3, 'clearing filters restores task rows');
      const view = [...results.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === 'View')!;
      view.click(); await until(() => !!document.querySelector('dialog[open]'));
      assert(document.querySelector('dialog[open]')?.textContent?.includes('Fictional Student 1'), 'existing task detail remains accessible');
      button('Close')!.click();
      await until(() => !document.querySelector('dialog[open]'));
    }
    assert(!button('Assign backup evaluator'), 'only appointment-based task assignment is available');

  }
  if (page === 'rubrics-empty' || page === 'rubrics-create') {
    const workspace = document.querySelector('#rubric-version-management')!;
    assert(!workspace.textContent?.includes('Select a rubric'), 'empty library does not ask users to select a nonexistent rubric');
    assert(!workspace.querySelector('[aria-label="Rubric version families"]'), 'empty library has no unused sidebar');
    const start = button('New rubric family');
    assert(!!start, 'empty library offers a direct create action');
    start!.focus(); assert(document.activeElement === start, 'empty-library create action is keyboard focusable');
    const emptyCard = workspace.querySelector('[data-rubric-empty]')!;
    assert(emptyCard?.textContent?.includes('No rubric families yet'), 'empty library explains what to create');
    assert(emptyCard.getBoundingClientRect().width >= workspace.getBoundingClientRect().width - 2, 'empty state uses the available workspace width');
    if (page === 'rubrics-create') {
      start!.click(); await until(() => !!document.querySelector('#rubric-family-code'));
      await until(() => document.activeElement === document.querySelector('#rubric-family-code'));
      assert(document.activeElement === document.querySelector('#rubric-family-code'), 'creation moves focus to the first family field');
      const dialog = document.querySelector('dialog[open]')!;
      assert(!!dialog.querySelector('form'), 'first-family form is in the open dialog');
      assert(!dialog.querySelector('[aria-label="Rubric version families"]'), 'first-family form has no empty sidebar');
      const bounds = dialog.getBoundingClientRect();
      assert(bounds.left >= 0 && bounds.right <= innerWidth, 'first-family dialog fits the viewport');
      assert(!!button('Create family'), 'existing family creation form remains usable');
    }
  }
  if (page === 'overview-error') {
    assert(!!document.querySelector('[role="alert"]'), 'failed reads show an error');
    assert([...document.querySelectorAll('h2')].some(node => node.textContent === 'Evaluation checks'), 'error state retains the evaluation checks heading');
    assert(!document.querySelector('#summary-cards-grid'), 'failed reads never display empty totals');
    assert(document.querySelectorAll('#checklist-card-section button').length === 3, 'metadata errors keep setup destinations available');
    assert(document.querySelector('#checklist-card-section')?.textContent?.includes('Not loaded'), 'failed metadata uses unknown setup status');
    assert(!!button('View mark records'), 'metadata errors keep records available');
    assert(!document.querySelector('#monitoring-card'), 'failed period metadata never shows misleading monitoring totals');
    fail = false; button('Retry')!.click();
    await until(() => !!document.querySelector('#summary-cards-grid'));
    assert(!document.querySelector('[role="alert"]'), 'retry recovers the overview');
  }
  if (page.startsWith('overview')) {
    await until(() => !!document.querySelector('#summary-cards-grid') && !document.body.textContent?.includes('Loading '));
    const tabs = [...document.querySelectorAll('[role="tablist"]')];
    assert(tabs.length === 1 && document.querySelector('#monitoring-card')?.contains(tabs[0]), 'only submission monitoring uses tabs');
    assert(tabs[0].textContent?.includes('Open & scheduled') && tabs[0].textContent?.includes('Closed'), 'monitoring exposes both period status tabs');
    const checksPanel = document.querySelector('#attention-needed-card')!;
    assert(checksPanel.getAttribute('aria-label') === 'Evaluation checks', 'evaluation checks have a distinct accessible name');
    assert(checksPanel.querySelector('h2')?.textContent === 'Evaluation checks', 'Marks checks are distinguished from dashboard attention');
    const setup = document.querySelector('#checklist-card-section')!;
    assert(setup.querySelectorAll('h3').length === 3, 'setup has three preparation jobs');
    assert(!setup.textContent?.includes('Monitor mark submissions'), 'monitoring is separate from setup');
    const routes = [['Manage mark entry periods', '/marks/config'], ['Manage rubric components', '/marks/rubrics'], ['Manage evaluation tasks', '/marks/tasks']];
    for (const [label, route] of routes) {
      const target = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
      target.focus(); assert(document.activeElement === target, `${label} is keyboard focusable`);
      target.click(); await until(() => document.querySelector('#route')?.textContent === route); assert(document.querySelector('#route')?.textContent === route, `${label} retains its route`);
    }
    if (empty) {
      assert(!document.querySelector('#summary-cards-grid .card-description'), 'empty summary avoids repeating setup instructions in every card');
      assert(!setup.textContent?.includes('Manage periods, marking criteria'), 'setup has one concise scope caption');
      assert(!checksPanel.textContent?.includes('Submission checks become useful'), 'evaluation checks omit unnecessary pre-task commentary');
      const start = checksPanel.querySelector<HTMLAnchorElement>('a');
      assert(start?.getAttribute('href') === '/marks/config', 'empty evaluation checks link directly to period configuration');
      start!.focus(); assert(document.activeElement === start, 'first setup action is keyboard focusable');
      start!.click(); await pause();
      assert(document.querySelector('#route')?.textContent === '/marks/config', 'first setup action opens period configuration');
      assert(document.body.textContent?.includes('No open or scheduled periods'), 'zero-task monitoring explains the empty state');
      assert(!document.querySelector('[role="progressbar"]'), 'zero tasks do not show a percentage');
      assert(!document.querySelector('#column-followup'), 'empty monitoring omits zero-value follow-up clutter');
    } else {
      assert(document.querySelector('[aria-label="Evaluation summary"]')?.textContent?.includes('Academic semester'), 'summary explicitly identifies semester scope');
      assert(checksPanel.textContent?.includes('All non-archived periods'), 'evaluation checks explicitly describe their broader scope');
      const overdue = document.querySelector<HTMLButtonElement>('[aria-label="Overdue: 1"]')!;
      overdue.click(); await pause();
      assert(document.querySelector('#route')?.textContent?.includes('status=Overdue'), 'monitoring preserves the overdue record filter');
    }
    button('View mark records')!.click(); await pause();
    assert(document.querySelector('#route')?.textContent?.includes('status=All%20Records'), 'all records remain available');
  }
  if (page === 'monitoring') {
    assert(document.querySelectorAll('#monitoring-card tbody tr').length === 1, 'monitoring displays one row per period');
    assert(!document.querySelector('#monitoring-card details'), 'monitoring omits duplicate follow-up and activity');
    const target = document.querySelector<HTMLButtonElement>('[aria-label="View records for Research project evaluation"]')!;
    assert(!!target, 'period progress has an accessible records action');
    target.click(); await pause();
    assert(document.querySelector('#route')?.textContent?.includes('status=All%20Records'), 'period records remain accessible');
  }
  if (page.startsWith('entry')) {
    const mark = document.querySelector<HTMLInputElement>('input[type=number]')!;
    assert(mark.getBoundingClientRect().height >= 42, 'mark input has usable height');
    const totalLabel = [...document.querySelectorAll('p')].find(row => row.textContent === 'Calculated total');
    const total = totalLabel?.nextElementSibling;
    assert(total?.textContent?.includes('0.00'), 'calculated total starts at zero');
    assert(!!total && getComputedStyle(total).color !== 'rgb(255, 255, 255)', 'calculated total is visible on its surface');
    const feedback = document.querySelector<HTMLTextAreaElement>('textarea')!;
    assert(!!feedback.labels?.length && feedback.getAttribute('aria-label')?.includes(component.name), 'component feedback has a persistent associated label and component name');
    assert(!!document.querySelector<HTMLTextAreaElement>(`#marks-comments-${task.id}`)?.labels?.length, 'overall comments have an associated visible label');
    assert(mark.getAttribute('aria-label')?.includes(component.name), 'score field identifies its rubric component');
    assert(!document.body.textContent?.includes('The total updates as you enter marks'), 'calculated total omits redundant instructions');
    if (page === 'entry-readonly') assert(mark.disabled && feedback.disabled && !button('Save draft') && !button('Submit marks'), 'read-only entry retains disabled fields and hides mutations');
    else if (page === 'entry-draft-only') {
      assert(!button('Save draft')?.disabled && button('Submit marks')?.disabled, 'draft-only capability retains save and blocks submission');
      assert(button('Submit marks')?.getAttribute('aria-describedby') === `marks-submit-help-${task.id}` && document.body.textContent?.includes('You can still save a draft'), 'blocked submission has one associated contextual explanation');
    } else {
      assert(!!button('Save draft') && !!button('Submit marks'), 'editable entry retains draft and submit actions');
      const score = async (value: string) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(mark, value);
        mark.dispatchEvent(new Event('input', { bubbles: true })); await pause();
      };
      for (const value of ['101', '-1']) {
        await score(value);
        assert(mark.getAttribute('aria-invalid') === 'true' && document.getElementById(mark.getAttribute('aria-describedby')!)?.textContent?.includes('between 0 and 100'), 'invalid score immediately identifies its range');
        assert(total?.textContent?.startsWith('—') && button('Save draft')?.disabled && button('Submit marks')?.disabled, 'invalid score hides the total and blocks both writes');
      }
      await score('');
      assert(!button('Save draft')?.disabled && !mark.hasAttribute('aria-invalid'), 'incomplete drafts can still be saved');
      for (const value of ['0', '100', '64.5']) {
        await score(value);
        assert(!mark.hasAttribute('aria-invalid') && !button('Save draft')?.disabled && !button('Submit marks')?.disabled, 'valid scores restore both actions');
      }
      assert(total.textContent?.includes('64.50'), 'score edits still update the calculated total');
      button('Submit marks')!.click(); await until(() => !!document.querySelector('dialog[open]'));
      assert(document.querySelector('dialog[open]')?.textContent?.includes('Submitted marks lock immediately'), 'submission consequences remain in confirmation');
      button('Review again')!.click(); await pause();
      assert(mark.value === '64.5', 'cancelling submission retains entered scores');
      if (page === 'entry-excess') await score('101');
      if (page === 'entry-negative') await score('-1');
    }
  }
  if (page === 'history-error') {
    assert(!!document.querySelector('#submitted-evaluation-results [role="alert"]') && !!button('Retry'), 'history failures expose contextual recovery');
    assert(!document.body.textContent?.includes('No submitted evaluations yet'), 'history failure is never shown as empty');
    assert(activeTaskReads === 0, 'restored history never calls active-task generation');
    fail = false; button('Retry')!.click(); await until(() => !!document.querySelector('#marks-entry-history p[role="status"]'));
    assert(document.querySelectorAll('tbody tr').length === 1 && submissionReads === 2 && activeTaskReads === 0, 'retry reads history only and restores submissions');
  }
  if (page === 'history-retained') {
    const root = () => document.querySelector('#marks-entry-history')!;
    const roleButton = (label: string) => [...root().querySelectorAll<HTMLButtonElement>('nav button')].find(node => node.textContent?.includes(label))!;
    const enter = async (id: string, value: string) => { const field = document.getElementById(id) as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); await pause(); };
    assert(activeTaskReads === 0 && submissionReads === 1, 'history has its own read without requiring active tasks');
    assert(root().querySelectorAll('tbody tr').length === 2 && root().querySelector('tbody tr')?.textContent?.includes('January evaluation'), 'cross-year submission timestamps sort newest first');
    assert(root().textContent?.includes('Assignment ended') && root().textContent?.includes('Assignment paused'), 'ended and paused assignments remain visible');
    await pickDate('marks-history-from', '2026-01-02'); await pickDate('marks-history-to', '2026-01-02');
    assert(root().querySelectorAll('tbody tr').length === 1 && root().querySelector('tbody')?.textContent?.includes('January evaluation'), 'inclusive date filters use the Malaysia day across midnight UTC');
    await pickDate('marks-history-from', '2026-02-01');
    assert(!!root().querySelector('#history-date-error') && document.querySelector('#marks-history-to')?.getAttribute('aria-invalid') === 'true', 'invalid date ranges get a local field-linked error');
    button('Clear filters')!.click(); await pause();
    assert(root().querySelectorAll('tbody tr').length === 2, 'clear restores role submissions and clears dates');
    await enter('marks-history-search', 'Earlier evaluation');
    assert(root().querySelectorAll('tbody tr').length === 1, 'period identity is searchable');
    button('Clear filters')!.click(); await pause();
    roleButton('My panel students').click(); await pause();
    assert(root().querySelectorAll('tbody tr').length === 1 && root().querySelector('tbody')?.textContent?.includes('Fictional Panel Submission'), 'history role switching isolates panel submissions');
    const view = button('View submission')!;
    if (innerWidth < 640) assert(view.getBoundingClientRect().right <= innerWidth, 'phone history keeps View submission visible without sideways scrolling');
    view.click(); await until(() => !!document.querySelector('[data-record-page]'));
    const detailPage = document.querySelector('[data-record-page]')!;
    assert(detailPage.textContent?.includes('Fictional Panel Submission') && detailPage.textContent?.includes('Research assessment') && !detailPage.querySelector('input,textarea'), 'retained submission opens with rubric context and no editable fields');
    assert(![...detailPage.querySelectorAll('button')].some(node => /Save draft|Submit marks|Reopen/.test(node.textContent || '')), 'history cannot expose academic write actions');
    const readsBeforeReturn = activeTaskReads;
    button('Back to Marks Entry History')!.click(); await until(() => !document.querySelector('[data-record-page]'));
    assert(roleButton('My panel students').getAttribute('aria-current') === 'page' && activeTaskReads === readsBeforeReturn, 'returning to history preserves the role without reloading active tasks');
    roleButton('My supervisees').click(); await pause();
  }
  if (page.startsWith('lecturer') || page === 'history' || page === 'history-empty') {
    const history = page.startsWith('history');
    const panel = document.querySelector('[data-workspace-filter-card]')!;
    assert(!!panel && !!button('Clear filters'), 'lecturer lists share the portal filter and reset pattern');
    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    assert(!!search.labels?.length && parseFloat(getComputedStyle(search).fontSize) === 12, 'lecturer search is labelled and uses shared filter typography');
    assert(!button('Apply') && !button('Apply filters'), 'lecturer lists filter without an Apply action');
    assert(!document.body.textContent?.includes('persisted') && !document.body.textContent?.includes('Important Notice'), 'lecturer lists avoid technical wording and duplicate notices');
    if (page === 'lecturer-error') {
      assert(!!document.querySelector('[role="alert"]') && !!button('Retry'), 'lecturer read failures retain contextual retry');
      assert(!document.querySelector('article[aria-label="Assigned tasks"]'), 'failed lecturer reads never display fabricated zero summary totals');
      fail = false; button('Retry')!.click(); await until(() => !!button('Start marking'));
    }
    if (page === 'lecturer-empty' || page === 'history-empty') {
      assert(document.body.textContent?.includes(history ? 'No submitted evaluations yet' : 'No supervisee marking tasks assigned.'), 'empty lecturer lists explain their actual state');
      assert(!document.body.textContent?.includes('Showing 1 to 0'), 'empty lists never claim the first row exists');
    } else {
      const enter = async (value: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, value); search.dispatchEvent(new Event('input', { bubbles: true })); await pause(); };
      await enter('no matching student');
      assert(document.body.textContent?.includes(history ? 'No submissions match your filters' : 'No tasks match your filters'), 'typing automatically produces a distinct filtered empty state');
      button('Clear filters')!.click(); await pause();
      const expectedRows = history || page.endsWith('-only') ? 1 : 2;
      assert(search.value === '' && document.querySelectorAll('tbody tr').length === expectedRows, 'reset restores lecturer results');
      const footer = document.querySelector(history ? 'nav[aria-label="Submitted Marks footer"]' : 'nav[aria-label="Evaluation tasks footer"]')!;
      const pageButtons = [...footer.querySelectorAll('button')]
        .filter(control => ['Previous', 'Next'].includes(control.textContent?.trim() ?? ''));
      assert(footer.querySelector('[role="status"]')?.textContent?.includes(`Page 1 of 1 · ${expectedRows} of ${expectedRows}`)
        && footer.querySelector<HTMLSelectElement>('select[aria-label="Rows per page"]')?.value === '10'
        && pageButtons.length === 2 && pageButtons.every(control => control.disabled),
      'the footer reports all matching rows on one page and disables navigation');
      if (!history && !page.endsWith('-only')) {
        const status = panel.querySelector<HTMLSelectElement>('select[aria-label="Task status"]')!;
        status.value = 'SUBMITTED'; status.dispatchEvent(new Event('change', { bubbles: true })); await pause();
        assert(document.querySelectorAll('tbody tr').length === 1 && document.body.textContent?.includes('1 of 2 tasks'), 'status filters update immediately with an accurate result count');
        button('Clear filters')!.click(); await pause();
        assert(!button('View student record'), 'student navigation is hidden when no destination was supplied');
        assert(![...document.querySelectorAll('button')].some(node => node.textContent?.trim() === '1'), 'lecturer results do not show inert pagination');
        button('View submission history')!.click(); await until(() => !!document.querySelector('#marks-entry-history p[role="status"]'));
        assert(document.body.textContent?.includes('Marks Entry History'), 'submission history remains reachable');
        button('Back to Marks Entry')!.click(); await until(() => !!document.querySelector('#mark-entry-tasks-list-block p[role="status"]'));
        assert(document.querySelectorAll('#mark-entry-tasks-list-block tbody tr').length === 2, 'returning from history restores the task list');
      }
    }
  }
  if (page.startsWith('lecturer')) {
    const roleButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Marking responsibility"] button')].find(node => node.textContent?.includes(label))!;
    assert(!!roleButton('My supervisees') && !!roleButton('My panel students'), 'both responsibilities remain visible even when empty');
    assert(!!document.querySelector('#mark-entry-tasks-list-block [data-workspace-filter-card]'), 'filters belong to the task results card');
    if (page === 'lecturer-empty') assert(!document.querySelector('#mark-entry-tasks-list-block table'), 'an empty queue omits table scaffolding');
    const firstAction = [...document.querySelectorAll<HTMLButtonElement>('#mark-entry-tasks-list-block tbody button')][0];
    if (firstAction && innerWidth < 640) assert(firstAction.getBoundingClientRect().right <= innerWidth && firstAction.getBoundingClientRect().left >= 0, 'phone rows expose the marking action without horizontal scrolling');
    if (page === 'lecturer-mixed') {
      assert(roleButton('My supervisees').textContent?.includes('1 pending marking task') && roleButton('My panel students').textContent?.includes('1 pending marking task'), 'both queues retain accessible pending task counts');
      roleButton('My panel students').click(); await pause();
      assert(roleButton('My panel students').getAttribute('aria-current') === 'page', 'panel responsibility is explicitly selected');
      const rows = document.querySelector('#mark-entry-tasks-list-block tbody')!;
      assert(rows.textContent?.includes('Fictional Panel Student') && !rows.textContent?.includes(task.studentName), 'panel results never mix supervisees');
      assert(document.querySelector('article[aria-label="Assigned tasks"]')?.textContent?.includes('2'), 'summary counts follow the selected responsibility');
      assert(!!button('Continue marking') && !!button('View submission'), 'actions describe draft and submitted states');
      button('Continue marking')!.click(); await until(() => !!document.querySelector('#mark-entry-detail-page'));
      const record = document.querySelector('[data-record-page]');
      assert(record?.querySelector('fieldset')?.textContent?.trim() === 'Panel Member', 'marking form keeps the panel responsibility visible');
      button('Back to Marks Entry')!.click(); await until(() => !document.querySelector('#mark-entry-detail-page'));
      assert(roleButton('My panel students').getAttribute('aria-current') === 'page', 'returning from a marking record retains role selection');
      button('View submission history')!.click(); await until(() => !!document.querySelector('#marks-entry-history p[role="status"]'));
      assert(document.body.textContent?.includes('as Panel member') && document.querySelector('tbody')?.textContent?.includes('Fictional Panel Submission') && !document.querySelector('tbody')?.textContent?.includes(task.studentName), 'history keeps the chosen marking responsibility');
      button('Back to Marks Entry')!.click(); await until(() => !!document.querySelector('#mark-entry-tasks-list-block p[role="status"]'));
      assert(roleButton('My panel students').getAttribute('aria-current') === 'page', 'returning preserves the selected responsibility');
      roleButton('My supervisees').click(); await pause();
    }
    if (page.endsWith('-only')) {
      const selected = 'My panel students';
      assert(roleButton(selected).getAttribute('aria-current') === 'page', 'first load opens an assigned responsibility');
      roleButton('My supervisees').click(); await pause();
      assert(document.body.textContent?.includes('No supervisee marking tasks assigned.') && !document.querySelector('table'), 'empty role remains selected without misleading rows');
      roleButton(selected).click(); await pause();
    }
  }
  if (page === 'rubrics' || page === 'rubrics-locked' || page === 'rubrics-list') {
    const familyRegion = document.querySelector<HTMLElement>('[role="region"][aria-label="Rubric families"]');
    const familyTable = familyRegion?.querySelector('table');
    assert(familyTable?.querySelector('caption')?.textContent?.trim() === 'Rubric families', 'the rubric family table has an accessible name');
    assert([...familyTable!.querySelectorAll('thead th')].every(node => node.getAttribute('scope') === 'col'), 'rubric family columns identify their scope');
    familyRegion!.focus();
    assert(document.activeElement === familyRegion && familyRegion!.tabIndex === 0, 'the rubric family table is keyboard-scrollable');
    const action = button('Manage rubric')!.getBoundingClientRect();
    const region = familyRegion!.getBoundingClientRect();
    assert(action.width > 0 && action.left >= region.left && action.right <= region.right && familyRegion!.scrollWidth <= familyRegion!.clientWidth + 1, 'Manage rubric is visible without scrolling sideways');
  }
  if (page === 'rubrics' || page === 'rubrics-locked') {
    button('Manage rubric')!.click();
    await until(() => !!document.querySelector('[aria-label="Assessment components"]'));
    const historyRegion = document.querySelector<HTMLElement>('[role="region"][aria-label="Rubric version history"]')!;
    const historyDisclosure = historyRegion.closest('details')!.querySelector('summary')!;
    historyDisclosure.click();
    historyRegion.focus();
    assert(document.activeElement === historyRegion && historyRegion.tabIndex === 0, 'the disclosed version history is keyboard-scrollable');
    historyDisclosure.click();
    if (page === 'rubrics-locked') {
      assert(document.body.textContent?.includes('Select New version to create an editable copy') && !!button('New version') && !button('Add component'), 'locked rubric explains the next action and keeps editing unavailable');
    } else {
      button('Add component')!.click();
      await until(() => !!document.querySelector('dialog[open]'));
      for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('dialog[open] input[placeholder], dialog[open] textarea[placeholder]')) assert(!!field.labels?.length, 'rubric component fields have persistent visible labels');
      button('Cancel')!.click();
      await until(() => !document.querySelector('dialog[open]'));
    }
  }
  if (page.startsWith('periods')) {
    const contextDetail = page === 'periods-context';
    const periodList = () => document.querySelector('[aria-label="Configured evaluation periods"]');
    const statusFilter = () => periodList()?.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Status"]');
    const selectStatus = async (label: string) => {
      statusFilter()!.click();
      await until(() => !!document.querySelector('[role="listbox"]'));
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node => node.textContent?.trim() === label);
      assert(!!option, 'the period status can be selected');
      option!.click(); await pause();
    };
    const managePeriod = (name: string) => periodList()?.querySelector<HTMLButtonElement>('[aria-label="Actions for ' + name + '"] button');
    const returnToList = async () => {
      button('Back to Mark Entry Periods')!.click();
      await until(() => !!periodList());
    };
    await until(() => contextDetail ? !!document.querySelector('form') : !!periodList());
    if (contextDetail) {
      assert(!!document.querySelector('form') && !periodList(), 'exact period context opens its editor directly');
      assert(document.querySelector<HTMLInputElement>('#marks-period-name')?.disabled, 'context-selected published identity stays locked');
      await returnToList();
    }
    assert(!document.querySelector('form'), 'browsing periods does not display the editor');
    if (page === 'periods-empty') {
      const emptyCard = document.querySelector('[data-period-empty]');
      assert(!!emptyCard && getComputedStyle(emptyCard).backgroundColor === 'rgb(255, 255, 255)', 'empty periods use the shared white workspace card');
      assert(!statusFilter(), 'empty page omits the redundant list filters');
      const newActions = [...document.querySelectorAll('button')].filter(node => node.textContent?.trim() === 'New period');
      assert(newActions.length === 1 && emptyCard!.textContent?.includes('Create your first period'), 'the list offers one creation action and explains the empty state');
      assert(!emptyCard!.querySelector('[role="alert"]'), 'an empty list is not presented as an alert');
    }
    if (page === 'periods') {
      for (const status of ['Draft', 'Open', 'Closed']) assert(periodList()?.textContent?.includes(status), status + ' status is visible in the list');
    }
    const hasArchived = page === 'periods-archived' || page === 'periods-archived-only';
    if (hasArchived) {
      assert(statusFilter()?.textContent?.trim() === 'Current periods', 'the list defaults to current periods');
      assert(!managePeriod(archivedPeriod.name), 'archived periods are hidden initially');
      if (page === 'periods-archived-only') assert(periodList()?.textContent?.includes('No matching periods'), 'the current filter has a clear empty state');
      await selectStatus('Archived periods');
      await until(() => !!managePeriod(archivedPeriod.name));
      assert(!managePeriod(period.name), 'archived-only filtering excludes current periods');
      managePeriod(archivedPeriod.name)!.click();
      await until(() => !!document.querySelector('form'));
      assert(document.querySelector<HTMLInputElement>('#marks-period-name')?.disabled && !button('Save changes') && !button('Archive period'), 'archived detail remains read-only');
      await returnToList();
      await selectStatus('Current periods');
      await until(() => !managePeriod(archivedPeriod.name) && statusFilter()?.textContent?.trim() === 'Current periods' && !button('New period')?.disabled);
    }
    if (page !== 'periods-empty' && page !== 'periods-archived-only') {
      managePeriod(period.name)!.click();
      await until(() => !!document.querySelector('form'));
      assert(!periodList(), 'period detail has its own focused view');
      assert(document.querySelector<HTMLInputElement>('#marks-period-name')?.disabled && !button('Save changes'), 'published period identity remains locked');
      assert(!!button('Manage periods & deadlines'), 'published deadline control retains its central destination');
      button('Close period early')!.click();
      await until(() => !!document.querySelector('[aria-label="Closure preview"]'));
      const dialog = document.querySelector('dialog[open]')!;
      const confirm = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === 'Close period');
      assert(confirm?.disabled, 'closure still requires its reason and acknowledgement');
      button('Cancel')!.click();
      await until(() => !document.querySelector('dialog[open]'));
      await returnToList();
    }
    assert(button('New period')?.disabled === false, 'new draft action is ready after browsing');
    button('New period')!.click();
    await until(() => !!document.querySelector('#marks-period-name') && document.activeElement === document.querySelector('#marks-period-name'));
    const name = document.querySelector<HTMLInputElement>('#marks-period-name')!;
    assert(name.value === '' && !name.disabled && document.body.textContent?.includes('New draft period'), 'New period opens a blank draft and focuses its name');
    assert(!periodList(), 'creation form is separate from period browsing');
    assert(name.getBoundingClientRect().top >= 0 && name.getBoundingClientRect().bottom <= innerHeight, 'first draft field is in view');
    if (page === 'periods-empty') {
      assert(document.querySelector('a[href="/marks/rubrics"]')?.textContent === 'Configure a rubric', 'missing rubric offers a direct setup destination');
      assert(button('Create draft')?.disabled, 'missing rubric still blocks creation');
    }
    await returnToList();
    assert(!document.querySelector('form'), 'returning to the list closes the editor without writing');
    assert(document.activeElement === periodList(), 'returning restores focus to the period list');
    if (page === 'periods-new') { button('New period')!.click(); await until(() => !!document.querySelector('form')); }
    if (page === 'periods-published') { managePeriod(period.name)!.click(); await until(() => !!document.querySelector('form')); }
    if (hasArchived) { await selectStatus('Include archived periods'); await until(() => !!managePeriod(archivedPeriod.name)); }
    window.scrollTo(0, 0);
  }
  if (['rubrics', 'rubrics-locked', 'history', 'submitted', 'completion'].includes(page)) {
    for (const table of document.querySelectorAll('table')) {
      assert(!!table.querySelector('caption'), 'data tables have an accessible description');
      assert([...table.querySelectorAll('thead th')].every(node => node.getAttribute('scope') === 'col'), 'column headers identify their scope');
      assert([...table.querySelectorAll('tbody th, tfoot th')].every(node => node.getAttribute('scope') === 'row'), 'row headers identify their scope');
      const region = table.closest<HTMLElement>('[role="region"]');
      assert(!!region?.getAttribute('aria-label') && region.tabIndex === 0, 'wide data tables provide named keyboard-scroll regions');
    }
  }
  if (page === 'office-overdue-draft' || page === 'office-extra-time-draft') {
    const granted = page === 'office-extra-time-draft';
    const record = document.querySelector('[data-record-page]')!;
    const headerStatus = record.querySelector('fieldset');
    assert(headerStatus?.textContent?.trim() === (granted ? 'Draft' : 'Overdue'), 'the header prioritizes an overdue submission and restores Draft during extra time');
    const deadline = record.querySelector('[role="region"][aria-labelledby="mark-submission-deadline"]');
    assert(granted ? deadline?.textContent?.includes('Extra time active') : deadline?.textContent?.includes('saved a draft'),
      'the deadline card explains the extension or saved draft');
    assert(!deadline?.textContent?.includes('Overdue'), 'the overdue badge appears only in the header');
    assert(deadline?.textContent?.includes('Submission deadline') && deadline.textContent?.includes('Malaysia time'), 'the effective deadline is shown in Malaysia time');
    assert(Boolean(deadline?.querySelector('time[datetime]')), 'the deadline exposes a machine-readable timestamp');
    const grant = button('Grant individual extra time');
    assert(Boolean(grant) === !granted, 'only the overdue task presents a recovery action');
    if (grant) {
      assert(deadline?.contains(grant), 'the recovery action is grouped with the deadline');
      grant.click();
      await until(() => document.querySelector('#route')?.textContent === '/dashboard/periods?semester=1&manage=window&task=4');
      assert(document.querySelector('#route-hash')?.textContent === '#marks-period-1', 'grant opens the exact evaluation period and task');
    }
  }
  if (page === 'office-detail') {
    assert(!!document.querySelector('table caption'), 'the results table has an accessible description');
    const assessments = [...document.querySelectorAll('dt')].filter(field => field.textContent === 'Assessment');
    assert(assessments.length === 1 && !!assessments[0].closest('dl')?.textContent?.includes('Research title'), 'assessment appears once in the student details card');
  }
  if (page === 'records-task-header') {
    const selector = document.querySelector<HTMLButtonElement>('button[aria-label="Mark entry period"]')!;
    const progress = document.querySelector<HTMLElement>('header strong')!;
    assert(selector?.textContent?.trim() === 'Test Supervisor 1', 'the period field shows its selected name');
    assert(parseFloat(getComputedStyle(progress).fontSize) > parseFloat(getComputedStyle(selector).fontSize), 'the submission count has a distinct type hierarchy');
    assert(document.querySelectorAll('table').length === 1, 'the task page uses one table');
  }
  if (page.startsWith('records') && page !== 'records-task-header') {
    const workspace = document.querySelector('#mark-entry-records-dashboard')!;
    assert(!document.querySelector('#records-metrics-grid'), 'records do not duplicate status counts in five cards');
    const surface = document.querySelector('#mark-records-table-container')!;
    assert(surface.contains(document.querySelector('#records-filters-card')), 'search and results share one workspace');
    const search = document.querySelector<HTMLInputElement>('#records-search')!;
    assert(search.labels?.[0]?.textContent?.trim() === 'Search records', 'search has an associated label');
    assert(parseFloat(getComputedStyle(search).paddingLeft) >= 32, 'search text clears its leading icon');
    assert(!document.querySelector('[role=tablist]'), 'status controls are filters rather than navigation tabs');
    const filterPanel = surface.querySelector('[data-workspace-filter-card]')!;
    assert(!!filterPanel, 'records reuse the same workspace filter panel as other modules');
    assert(parseFloat(getComputedStyle(filterPanel).paddingTop) === (innerWidth >= 640 ? 20 : 12), 'record panel matches appointment desktop/mobile padding');
    const moreFilters = filterPanel.querySelector<HTMLDetailsElement>('#records-more-filters')!;
    assert(!!moreFilters && !moreFilters.open, 'secondary filters start collapsed');
    assert([...filterPanel.querySelectorAll('select')].filter(select => !moreFilters.contains(select)).map(select => select.getAttribute('aria-label')).join() === 'Semester,Evaluation period', 'only semester and evaluation period accompany search');
    moreFilters.open = true;
    const recordStatus = filterPanel.querySelector<HTMLSelectElement>('select[aria-label="Record status"]')!;
    assert(!!recordStatus, 'records have one labelled status control');
    assert(!button('Apply filters') && !search.form, 'records filter automatically without an Apply button or submission form');
    assert(parseFloat(getComputedStyle(search).fontSize) === 12 && parseFloat(getComputedStyle(filterPanel.querySelector('button[aria-label="Record status"]')!).fontSize) === 12, 'record filter values use the shared 12px font');
    assert(parseFloat(getComputedStyle(search.labels![0]).fontSize) === 14, 'record filter labels use the shared 14px label');
    if (innerWidth >= 1280) assert(Math.abs(search.getBoundingClientRect().bottom - filterPanel.querySelector('button[aria-label="Evaluation period"]')!.getBoundingClientRect().bottom) < 2, 'desktop search and period controls align along the same baseline');
    assert(surface.getBoundingClientRect().top < (page === 'records-monitoring-empty' ? 600 : 230), 'records workspace starts close to the heading, allowing its dashboard monitoring notice');
    if (page === 'records-error') {
      assert(!!workspace.querySelector('[role=alert]') && !!button('Retry'), 'record read errors retain retry');
      assert(recordStatus.options[0].textContent?.includes('—'), 'failed reads do not invent zero counts');
      fail = false; button('Retry')!.click(); await until(() => surface.querySelectorAll('tbody tr').length === 3);
      assert(!workspace.querySelector('[role=alert]'), 'records recover after retry');
    } else if (page === 'records-monitoring-empty') {
      assert(!workspace.querySelector('table'), 'empty monitoring scope omits the empty table');
      assert(workspace.textContent?.includes('No records in this monitoring view'), 'empty monitoring scope is distinguished from an empty registry');
      assert(recordStatus.selectedOptions[0].textContent?.includes('(0)'), 'status count reflects the empty monitoring scope');
      assert(!!button('Clear monitoring view'), 'monitoring scope can still be cleared independently');
    } else if (page === 'records-empty') {
      assert(!workspace.querySelector('table'), 'empty registry omits wide table scaffolding');
      assert(workspace.textContent?.includes('No mark records yet'), 'empty registry explains that no records exist');
      assert(!document.querySelector('#records-pagination-footer'), 'empty registry has no meaningless pagination');
    } else if (page === 'records-legacy') {
      assert(recordStatus.value === 'Overdue', 'legacy applied status is visible in the single status filter');
      assert(surface.querySelectorAll('tbody tr').length === 1, 'legacy status continues to constrain records');
      assert(recordStatus.value === 'Overdue', 'restored status stays visible with automatic filtering');
      button('Clear filters')!.click(); await pause();
      assert(surface.querySelectorAll('tbody tr').length === 3, 'reset clears legacy status state');
    } else if (page === 'records-paged') {
      assert(surface.querySelectorAll('tbody tr').length === 10, 'records default to ten rows per page');
      assert(document.querySelectorAll('#records-pagination-footer button').length <= 7, 'pagination stays bounded for many records');
      const footer = document.querySelector<HTMLElement>('#records-pagination-footer')!;
      const summary = footer.querySelector<HTMLElement>('[aria-live]')!;
      const next = [...footer.querySelectorAll('button')].find(control => control.textContent?.trim() === 'Next')!;
      const navigation = next.parentElement!;
      const footerBox = footer.getBoundingClientRect();
      const summaryBox = summary.getBoundingClientRect();
      assert(Math.abs((footerBox.left + footerBox.right) / 2 - (summaryBox.left + summaryBox.right) / 2) < 2, 'footer summary stays centred');
      assert(navigation.getBoundingClientRect().right <= footerBox.right, 'footer navigation fits its container');
      // TablePagination uses the footer's @lg container query (32rem).
      const gridWidth = summary.parentElement!.getBoundingClientRect().width;
      const rowLayout = gridWidth >= 32 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const sizeBox = footer.querySelector('label')!.getBoundingClientRect();
      const navBox = navigation.getBoundingClientRect();
      assert(rowLayout
        ? sizeBox.right < summaryBox.left && navBox.left > summaryBox.right
        : sizeBox.bottom <= summaryBox.top && navBox.top >= summaryBox.bottom, 'pagination reflows within the table card');
      const rowsPerPage = footer.querySelector<HTMLSelectElement>('select[aria-label="Rows per page"]')!;
      assert([...rowsPerPage.options].map(option => option.value).join(',') === '10,25,50', 'page size offers 10, 25 and 50 rows');
      const choosePageSize = async (size: string) => {
        footer.querySelector<HTMLButtonElement>('button[aria-label="Rows per page"]')!.click(); await pause();
        [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent?.trim() === size)!.click(); await pause();
      };
      next.click(); await pause();
      await choosePageSize('25');
      assert(summary.textContent?.trim() === 'Page 1 of 5 · 120 records', 'changing page size returns to the first page');
      assert(surface.querySelectorAll('tbody tr').length === 25, '25 rows are visible');
      await choosePageSize('50');
      assert(surface.querySelectorAll('tbody tr').length === 50, '50 rows are visible');
      for (let pageNumber = 1; pageNumber < 3; pageNumber++) { next.click(); await pause(); }
      assert(summary.textContent?.trim() === 'Page 3 of 3 · 120 records', 'last page remains accessible');
      assert(surface.querySelectorAll('tbody tr').length === 20, 'last page shows the remaining records');
      assert(next.disabled, 'last page disables next');
      recordStatus.value = 'Overdue'; recordStatus.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      assert(document.querySelector('#records-pagination-footer [aria-live]')?.textContent?.startsWith('Page 1 of '), 'filtering resets pagination');
    } else {
      assert(surface.querySelectorAll('tbody tr').length === 3, 'initial records are visible');
      const statusControl = filterPanel.querySelector<HTMLButtonElement>('button[aria-label="Record status"]')!;
      statusControl.focus(); assert(document.activeElement === statusControl, 'status filter is keyboard focusable');
      recordStatus.value = 'Overdue'; recordStatus.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      assert(recordStatus.value === 'Overdue' && surface.querySelectorAll('tbody tr').length === 1, 'status dropdown narrows records immediately');
      button('Clear filters')!.click(); await pause();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(search, 'no-such-student'); search.dispatchEvent(new Event('input', { bubbles: true })); await pause();
      assert(workspace.textContent?.includes('No records match your filters'), 'typing filters records automatically');
      assert(!workspace.querySelector('table'), 'filtered empty results omit table scaffolding');
      button('Clear filters')!.click(); await pause();
      assert(search.value === '' && surface.querySelectorAll('tbody tr').length === 3, 'clear restores search and status together');
      const programme = filterPanel.querySelector<HTMLSelectElement>('select[aria-label="Programme"]')!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(programme, 'Master of Computer Science');
      programme.dispatchEvent(new Event('change', { bubbles: true })); await pause();
      assert(surface.querySelectorAll('tbody tr').length === 2, 'programme filter narrows records automatically');
      assert(programme.value === 'Master of Computer Science', 'applied programme remains visible in the filter grid');
      button('Clear filters')!.click(); await pause();
      assert(surface.querySelectorAll('tbody tr').length === 3, 'reset clears secondary filters');
      for (const [field, value, label] of [['Semester', 'Semester II 2026/2027', 'semester'], ['Evaluator', 'Fictional Evaluator Two', 'evaluator']]) {
        const select = filterPanel.querySelector<HTMLSelectElement>(`select[aria-label="${field}"]`)!;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
        select.dispatchEvent(new Event('change', { bubbles: true })); await pause();
        assert(surface.querySelectorAll('tbody tr').length === 1, `${label} filter narrows records automatically`);
        button('Clear filters')!.click(); await pause();
      }

      assert(surface.querySelectorAll('thead th').length === 6, 'related record metadata is grouped into six columns');
      assert(!!surface.querySelector('caption'), 'record table has an accessible caption');
      const table = surface.querySelector<HTMLElement>('[data-mark-record-table]')!;
      if (table.getClientRects().length) {
        const heading = getComputedStyle(table.querySelector('th')!);
        const cell = getComputedStyle(table.querySelector('td')!);
        assert(heading.fontSize === '12px' && heading.fontWeight === '600' && heading.textTransform === 'none', 'record headers use the shared table typography');
        assert(cell.fontSize === '12px' && [...table.querySelectorAll('.table-primary, .table-note')].every(line => getComputedStyle(line).fontSize === '12px'), 'desktop record text uses the 12px size');
        assert(cell.paddingBlockStart === '18px' && cell.paddingBlockEnd === '18px' && cell.verticalAlign === 'top', 'record cells use roomier padding and align at the top');
        assert(table.parentElement!.scrollWidth <= table.parentElement!.clientWidth + 1, 'desktop results fit the table region');
        const overdue = [...table.querySelectorAll('.table-primary')].find(node => node.textContent === 'Overdue by 7 days');
        assert(overdue, 'overdue deadline includes the age');
        assert(overdue?.parentElement?.querySelector('time')?.textContent === '20 Nov 2026', 'table shows the same Malaysia due date as the card');
        const label = document.createRange();
        label.selectNodeContents(overdue!);
        assert(label.getClientRects().length === 1, 'a short overdue deadline fits on one line');
      } else {
        assert(!!surface.querySelector('.mark-record-cards')?.getClientRects().length, 'record cards replace the table when space is limited');
        const overdueCard = [...surface.querySelectorAll('.mark-record-card')].find(card => card.textContent?.includes('DEMO-002'))!;
        const value = (label: string) => [...overdueCard.querySelectorAll('dt')].find(term => term.textContent === label)?.nextElementSibling;
        assert(value('Evaluator')?.textContent?.includes('Fictional Evaluator'), 'record card identifies the assigned evaluator');
        assert(value('Evaluator')?.textContent?.includes('Panel'), 'record card shows the evaluator role');
        assert(value('Deadline')?.textContent?.includes('Overdue by 7 days'), 'record card retains the overdue age');
        assert(value('Deadline')?.querySelector('time')?.textContent === '20 Nov 2026', 'record card shows the due date in Malaysia');
        assert(value('Deadline')?.querySelector('time')?.getAttribute('datetime') === '2026-11-19T17:30:00Z', 'record card retains the exact deadline timestamp');
      }
      const openRecord = [...surface.querySelectorAll<HTMLButtonElement>('button[aria-label^="Open mark record REC-1"]')].find(button => button.getClientRects().length);
      assert(openRecord, 'the active layout exposes the record action');
      openRecord!.click(); await pause();
      assert(document.querySelector('#route')?.textContent === '/marks/records/REC-1', 'record detail retains its identifier');
    }
  }
  const pageTitle = document.querySelector('h1');
  if (pageTitle) {
    assert(parseFloat(getComputedStyle(pageTitle).fontSize) >= 24, 'page title retains the portal heading scale');
    assert(parseFloat(getComputedStyle(pageTitle).fontWeight) >= 600, 'page title retains heading emphasis');
  }
  assert(writes === 0, 'visual review performs no writes');
  assert(unknown.length === 0, `all fixture reads are explicitly mocked (${unknown.join(', ')})`);
  assert(document.documentElement.scrollWidth <= innerWidth + 1, 'page has no horizontal overflow');
  const clipped = [...document.querySelectorAll<HTMLElement>('h1,h2,h3')].filter(node => node.getBoundingClientRect().width && node.scrollWidth > node.clientWidth + 1).map(node => node.textContent);
  assert(!clipped.length, 'headings remain readable');
  document.activeElement instanceof HTMLElement && document.activeElement.blur();
  parent.postMessage({ type: 'marks-visual-results', page, width: innerWidth, checks }, location.origin);
} catch (error) { parent.postMessage({ type: 'marks-visual-results', page, width: innerWidth, checks, error: String(error) }, location.origin); }
