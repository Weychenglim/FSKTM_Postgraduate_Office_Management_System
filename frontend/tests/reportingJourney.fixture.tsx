import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { WorkflowReports } from '../src/components/WorkflowReports';
import { StudentRecordPage } from '../src/components/StudentRecordPage';
import { StudentMyRecords } from '../src/components/StudentMyRecords';
import { NotificationsProvider } from '../src/context/NotificationsContext';
import { getStudentById } from '../src/services/studentsApi';
import { WorkflowReconciliationCentre } from '../src/components/WorkflowReconciliationCentre';
import { TimelineManagement } from '../src/components/TimelineManagement';
import { ListState } from '../src/components/ListState';
import { RecordPageProvider } from '../src/components/RecordPage';
import { setAuthToken, request, requestBlob } from '../src/services/apiClient';
import type { UserRole, WorkflowReport, StudentProgressDossier as Dossier, ReconciliationListResponse, StudentRecord } from '../src/types';

const checks: string[] = [];
const check = (value: unknown, label: string) => { if (!value) throw Error(label); checks.push(label); };
const pause = () => new Promise(resolve => setTimeout(resolve, 35));
const text = () => document.getElementById('root')!.textContent ?? '';
const until = async (predicate: () => unknown) => {
  for (let i = 0; i < 650; i++) { if (predicate()) return; await pause(); }
  throw Error('A05 timed out: ' + text().slice(-900));
};
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(node => node.getClientRects().length);
const button = (label: string) => buttons().find(node => node.textContent?.trim() === label);
const click = async (label: string, scope: ParentNode = document) => {
  const node = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(node => node.getClientRects().length && node.textContent?.trim() === label);
  if (!node || node.disabled) throw Error('Missing or disabled A05 button: ' + label);
  node.click(); await pause();
};
const enter = async (node: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  if (!node) throw Error('Missing A05 input');
  Object.getOwnPropertyDescriptor(node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, 'value')!.set!.call(node, value);
  node.dispatchEvent(new Event('input', { bubbles: true })); await pause();
};
const choose = async (label: string, value: string) => {
  const select = [...document.querySelectorAll('label')].find(node => node.textContent?.includes(label))?.querySelector('select');
  if (!select) throw Error('Missing A05 select ' + label);
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true })); await pause();
};
const openTab = async (label: string) => {
  const tab = buttons().find(node => node.getAttribute('role') === 'tab' && node.textContent?.trim() === label);
  if (tab) { tab.click(); await pause(); return; }
  const menu = buttons().find(node => node.getAttribute('aria-label') === 'Section');
  if (!menu) throw Error('Missing A05 section ' + label);
  menu.click(); await pause();
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node => node.textContent?.trim() === label);
  if (!option) throw Error('Missing A05 section option ' + label);
  option.click(); await pause();
};
// Loads a record by id and keys the page by student, as Student Registry does.
function RecordHost({ id, role }: { id: string; role: UserRole }) {
  const [student, setStudent] = React.useState<StudentRecord | null>(null);
  const [missing, setMissing] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    setStudent(null); setMissing(false);
    getStudentById(id).then(row => { if (!live) return; if (row) setStudent(row); else setMissing(true); }).catch(() => { if (live) setMissing(true); });
    return () => { live = false; };
  }, [id]);
  if (missing) return <p>Student record not found</p>;
  if (!student) return <p>Loading student record</p>;
  return <StudentRecordPage key={student.id} student={student} readOnly={role !== 'Office Staff/Admin'} showProjectStages={false}
    onBack={() => {}} setStudent={setStudent} onListChanged={() => {}} notify={() => {}} />;
}
let root: Root | null = null;
const nativeFetch = window.fetch.bind(window);
const downloads: { filename: string; url: string }[] = [];
const nativeAnchorClick = HTMLAnchorElement.prototype.click;
// Capture only the native save boundary. Real authorized XLSX bytes are fetched
// and independently parsed; filesystem/browser-download acceptance remains A07.
HTMLAnchorElement.prototype.click = function () {
  if (this.download) { downloads.push({ filename: this.download, url: this.href }); return; }
  nativeAnchorClick.call(this);
};
let failingPath = '', holdPath = '', release: (() => void) | undefined;
let held = false, exportReads = 0, injectPrivateClosure = false;
window.fetch = async (input, init) => {
  const path = new URL(String(input), location.origin).pathname;
  if (failingPath && path === failingPath) throw new TypeError('A05 simulated transport outage');
  const response = await nativeFetch(input, init);
  if (path.endsWith('/reports/export/') && response.ok) exportReads++;
  if (holdPath && path === holdPath) {
    holdPath = ''; held = true;
    await new Promise<void>(resolve => { release = resolve; });
  }
  if (injectPrivateClosure && path.includes('/dashboard/progress/') && response.ok) {
    const data = await response.json() as Dossier;
    for (const row of data.supervisor?.records ?? []) {
      if (row.appointment) row.appointment.endReason = 'PRIVATE injected primary closure';
      row.workflow = [{ id: 999999, action: 'OFFICE_CANCEL_PARTICIPANT_LIFECYCLE',
        actorName: 'PRIVATE audit actor', actorRole: 'Office Staff/Admin',
        previousStatus: 'ACTIVE', newStatus: 'WITHDRAWN', reason: 'PRIVATE injected workflow audit',
        createdAt: '2026-10-28T12:00:00Z' }];
    }
    for (const row of data.supervisoryTeam?.appointments ?? []) {
      row.endReason = 'PRIVATE injected supporting closure';
    }
    return new Response(JSON.stringify(data), { status: response.status,
      headers: { 'Content-Type': 'application/json' } });
  }
  return response;
};
const report = (result: unknown) => {
  document.getElementById('journey-results')!.textContent = JSON.stringify(result);
  window.parent.postMessage({ type: 'a05-results', result }, location.origin);
};
try {
  const config = await (await fetch('/journey-config')).json();
  const roles: Record<string, UserRole> = { office: 'Office Staff/Admin', coordinator: 'Programme Coordinator', primary: 'Lecturer', supporting: 'Lecturer', student: 'Student' };
  const render = (content: React.ReactNode) => root!.render(<MemoryRouter><ListState.Provider value={new Map()}><RecordPageProvider>{content}</RecordPageProvider></ListState.Provider></MemoryRouter>);
  const mount = async (actor: string, content: React.ReactNode) => {
    root?.unmount(); root = createRoot(document.getElementById('root')!);
    setAuthToken(config.tokens[actor]); render(content); await pause();
  };
  const record = (id: string, role: UserRole = 'Office Staff/Admin') => <RecordHost id={id} role={role} />;
  const profile = () => <NotificationsProvider><StudentMyRecords onNavigate={() => {}} currentUser={{
    id: config.matricNo, email: '', role: 'Student', fullName: config.studentName, department: config.programme ?? '', studentId: config.matricNo,
  }} /></NotificationsProvider>;
  const recordReady = () => text().includes('Back to Student Registry') && !text().includes('Loading student record');
  const denied = async (path: string, expected: number) => {
    let code: number | undefined;
    try { await request(path); } catch (error) { code = (error as { status: number }).status; }
    check(code === expected, `${path} rejects outside-scope access with ${expected}`);
  };
  const geometry = () => check(document.documentElement.scrollWidth <= innerWidth + 1, 'Production layout stays within the exact viewport');
  check(innerWidth === config.width, 'Browser uses exact requested CSS width');

  if (config.mode === 'privacy') {
    setAuthToken(config.tokens.student);
    const publicData = await request<Dossier>(`/dashboard/progress/${config.matricNo}/`);
    check(publicData.student.status === 'Withdrawn' && publicData.marks === null, 'Terminal Student dossier retains public status without Marks');
    check(!JSON.stringify(publicData).includes('PRIVATE'), 'Real terminal dossier API excludes private lifecycle and closure reasons');
    const applications = await request<unknown>('/appointments/supervisor/applications/');
    check(!JSON.stringify(applications).includes('PRIVATE'), 'Real Student request list excludes private lifecycle reasons');
    const recordId = publicData.supervisor!.records[0].recordId;
    const application = await request<unknown>(`/appointments/supervisor/applications/${recordId}/`);
    check(!JSON.stringify(application).includes('PRIVATE'), 'Real Student request detail excludes private lifecycle reasons');
    await mount('student', profile());
    await until(() => text().includes('My Profile') && text().includes('Co-supervisor'));
    check(!text().includes('PRIVATE') && text().includes('Co-supervisor'), 'Student sees ended team history without staff reasons');
    geometry();
    // Deliberately contaminated supplied data tests the UI's independent guard.
    // The unmodified API was checked above; all underlying records remain real.
    injectPrivateClosure = true;
    await mount('student', profile());
    await until(() => text().includes('My Profile') && text().includes('Co-supervisor'));
    check(!text().includes('PRIVATE'), 'Public UI suppresses private closure fields and workflow audits even in contaminated data');
    injectPrivateClosure = false;
    await mount('office', record(config.matricNo));
    await until(recordReady);
    await openTab('Supervisor & Panel');
    await until(() => text().includes('PRIVATE lifecycle decision'));
    check(text().includes('PRIVATE lifecycle decision'), 'Office Student Record retains persisted closure reasons and history');
    const staff = await request<{ appointmentLifecycle: { endReason: string; lifecycle: unknown[] } }>(`/appointments/supervisor/applications/${recordId}/`);
    check(staff.appointmentLifecycle.endReason === 'PRIVATE lifecycle decision' && staff.appointmentLifecycle.lifecycle.length > 0,
      'Office request API retains closure reason and immutable audit');
    check(!publicData.visibleSections.includes('MARKS'), 'Terminal Student section allowlist still excludes Marks');
    geometry();
  } else if (config.mode === 'race') {
    setAuthToken(config.tokens.office);
    const oldTitle = (await request<Dossier>(`/dashboard/progress/${config.matricNo}/`)).supervisor?.records[0]?.researchTitle ?? '';
    const foreign = await request<Dossier>(`/dashboard/progress/${config.foreignMatric}/`);
    check(oldTitle && !foreign.supervisor?.records.some(row => row.researchTitle === oldTitle), 'Race students have distinct research records');
    holdPath = `/api/dashboard/progress/${config.matricNo}/`;
    await mount('office', record(config.matricNo));
    await until(() => held);
    check(text().includes(config.studentName), 'The record opens while its progress response is held after real HTTP completes');
    render(record(config.foreignMatric));
    await until(() => text().includes(config.foreignName) && recordReady());
    check(!text().includes(config.studentName), 'Newer exact student record renders without the pending old record');
    await openTab('Supervisor & Panel');
    await until(() => !text().includes('Loading...'));
    release!(); await pause(); await pause();
    check(text().includes(config.foreignName) && !text().includes(oldTitle), 'Late previous-student progress cannot replace the current record');
    held = false; holdPath = `/api/dashboard/progress/${config.matricNo}/`;
    render(record(config.matricNo)); await until(() => held);
    const releaseOld = release!;
    held = false; holdPath = `/api/dashboard/progress/${config.foreignMatric}/`;
    render(record(config.foreignMatric)); await until(() => held);
    const releaseCurrent = release!;
    releaseOld(); await pause(); await pause();
    check(text().includes('Loading...') && !text().includes(oldTitle), 'Old completion cannot dismiss the newer request loading state');
    releaseCurrent(); await until(() => !text().includes('Loading...'));
    check(text().includes(config.foreignName) && !text().includes(oldTitle), 'The newer pending request resolves to its own identity');
    geometry();
  } else if (config.mode === 'reports') {
    for (const actor of ['office', 'coordinator', 'primary', 'supporting']) {
      await mount(actor, <WorkflowReports currentUserRole={roles[actor]} onBack={() => {}} onNavigateToRoute={() => {}} />);
      await until(() => button('Download XLSX') && !button('Download XLSX')!.disabled);
      const data = await request<WorkflowReport>('/dashboard/reports/?semester=all');
      const total = ['supervisor', 'panel', 'researchAmendments', 'marks', 'timeline'].reduce((sum, key) => sum + ((data as any)[key]?.total ?? 0), 0);
      check(total === data.overview.totalRecords, `${actor} totals equal its authorized sections`);
      if (actor === 'coordinator') {
        check(data.marks === null && data.capacity === null, 'Coordinator report omits Marks and faculty capacity');
        check(!JSON.stringify(data).includes(config.foreignMatric), 'Coordinator data excludes foreign programme records');
      }
      if (actor === 'supporting') {
        check(data.marks?.total === 0, 'Supporting appointment alone grants no Marks reporting');
      }
      await choose('Academic semester', 'all');
      await until(() => !button('Download XLSX')!.disabled);
      const count = exportReads;
      await click('Download XLSX');
      await until(() => exportReads > count && document.body.textContent?.includes('Downloaded workflow_analytics_report.xlsx'));
      check(exportReads === count + 1, `${actor} download uses one real authorized export request`);
      check(downloads.at(-1)?.filename === 'workflow_analytics_report.xlsx' && downloads.at(-1)?.url.startsWith('blob:'), `${actor} download prepares the named XLSX blob`);
      const blob = await requestBlob('/dashboard/reports/export/?semester=all');
      check(blob.size > 1000 && blob.type.includes('spreadsheetml'), `${actor} workbook response contains actual XLSX bytes`);
      if (actor === 'office') {
        await choose('Programme', config.programme);
        await until(() => !button('Download XLSX')!.disabled);
        const scoped = await request<WorkflowReport>(`/dashboard/reports/?semester=all&programme=${encodeURIComponent(config.programme)}`);
        check(!JSON.stringify(scoped.supervisor).includes(config.foreignMatric), 'Office programme filter narrows persisted workflow rows');
        failingPath = '/api/dashboard/reports/';
        await choose('Academic semester', 'unassigned');
        await until(() => button('Retry'));
        check(button('Download XLSX')!.disabled, 'Failed report reads disable exporting stale data');
        failingPath = ''; await click('Retry');
        await until(() => !button('Download XLSX')!.disabled);
        check(text().includes('Workflow reports'), 'Report retry recovers through the real backend');
      }
      geometry();
    }
    await mount('student', profile());
    await until(() => text().includes('My Profile') && document.querySelector('[role="tablist"]') && !text().includes('Loading your records'));
    check(!buttons().some(node => node.textContent?.trim() === 'Marks'), 'Student profile UI exposes no Marks tab');
    check(!text().includes('PRIVATE'), 'Student rendered profile contains no private fixture reasons');
    const publicData = await request<Dossier>(`/dashboard/progress/${config.matricNo}/`);
    check(publicData.visibility === 'PUBLIC' && publicData.marks === null, 'Student API also redacts Marks');
    check(!JSON.stringify(publicData).includes('PRIVATE'), 'Student API excludes private Office calendar and nomination reasons');
    await denied(`/dashboard/progress/${config.foreignMatric}/`, 404);
    await denied('/dashboard/reports/', 403);
    await denied('/dashboard/reports/export/', 403);
    await denied('/dashboard/reconciliation/', 403);
    geometry();
    failingPath = `/api/dashboard/progress/${config.matricNo}/`;
    await mount('office', record(config.matricNo));
    await until(recordReady);
    await openTab('Supervisor & Panel');
    await until(() => button('Try again'));
    check(!text().includes('Active supervisor appointment') && !buttons().some(node => node.getAttribute('role') === 'tab' && node.textContent?.trim() === 'Marks'), 'Failed progress load exposes no stale supervision or marks');
    failingPath = ''; await click('Try again');
    await until(() => !text().includes('Loading...') && !button('Try again'));
    check(text().includes(config.studentName) && text().includes('Supervisor'), 'Progress retry recovers the exact authorized record');
    await openTab('Marks');
    await until(() => text().includes('Historical period'));
    check(text().includes('Historical period') && !text().includes('Foreign research'), 'Office Marks dossier stays scoped to the selected student');
    geometry();
  } else {
    await mount('office', <WorkflowReconciliationCentre onBack={() => {}} onNavigateToRoute={() => {}} />);
    await until(() => document.querySelector('input[type="search"]'));
    await enter(document.querySelector('input[type="search"]')!, config.foreignMatric);
    await until(() => button('Review issue'));
    const checkedBefore = document.querySelector<HTMLTimeElement>('.office-tool-heading time')!.dateTime;
    const listing = await request<ReconciliationListResponse>(`/dashboard/reconciliation/?pageSize=100&search=${config.foreignMatric}`);
    const issue = listing.results.find(row => row.issueType === 'SEMESTER_UNASSIGNED' && row.recordId === String(config.legacyId))!;
    check(!!issue, 'Real reconciliation finds the exact synthetic legacy request');
    const reviewLabel = `Review ${issue.title} for ${config.foreignMatric}`;
    const findingButton = () => buttons().find(node => node.getAttribute('aria-label') === reviewLabel);
    const reviewButton = findingButton();
    if (!reviewButton) throw Error('The exact legacy issue is missing from the Office list');
    reviewButton.click();
    await until(() => text().includes('Reason for repair'));
    check(button('Review and confirm repair')!.disabled, 'Repair starts blocked without reason and acknowledgement');
    await enter(document.querySelector('textarea')!, 'A05 verified browser repair');
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); await pause();
    check(!button('Review and confirm repair')!.disabled, 'Reason and explicit acknowledgement enable review');
    let stale = 0;
    try { await request(`/dashboard/reconciliation/issues/${issue.issueId}/apply/`, { method: 'POST', body: JSON.stringify({
      expectedFingerprint: '0'.repeat(64), reason: 'Reject stale browser evidence', resolution: { action: 'ASSIGN_SEMESTER', semesterId: config.semesterId },
    }) }); } catch (error) { stale = (error as { status: number }).status; }
    check(stale === 409, 'Real API rejects stale preview without applying the repair');
    await click('Review and confirm repair');
    await until(() => document.querySelector('dialog[open]'));
    check(document.querySelector('dialog[open]')!.textContent?.includes('A05 verified browser repair'), 'Confirmation identifies the entered repair reason');
    await click('Apply audited repair', document.querySelector('dialog[open]')!);
    await until(() => text().includes('Repair completed'));
    check(!button('Review and confirm repair'), 'Committed repair cannot be submitted twice from the detail');
    const audits = await request<any>(`/dashboard/reconciliation/audits/?entityType=SUPERVISOR_APPLICATION&entityId=${config.legacyId}`);
    check(audits.results.length === 1 && audits.results[0].reason === 'A05 verified browser repair', 'Exact real repair audit records the Office reason once');
    const repaired = await request<WorkflowReport>(`/dashboard/reports/?semester=${config.semesterCode}`);
    check(repaired.supervisor?.records.some(row => String(row.recordId) === String(config.legacyId)), 'Repair immediately reconciles the source-semester report');
    await click('Back to Workflow Reconciliation');
    await until(() => {
      const checked = document.querySelector<HTMLTimeElement>('.office-tool-heading time');
      return checked && Date.parse(checked.dateTime) > Date.parse(checkedBefore);
    });
    check(!findingButton() && !button('Recheck records'),
      'The automatic refresh removes the repaired semester finding without a manual recheck');
    geometry();
    await mount('office', <TimelineManagement onBack={() => {}} onManageSemesters={() => {}} />);
    await until(() => button('Entries'));
    await click('Entries');
    await until(() => text().includes('A05 public milestone'));
    check(text().includes('PRIVATE Office calendar'), 'Office calendar reads both authorized audiences');
    // Use production service contracts for persisted CRUD, then verify the real management/history UI.
    const created = await request<any>('/dashboard/timeline/entries/', { method: 'POST', body: JSON.stringify({
      semesterId: config.semesterId, level: 'P1', title: 'A05 browser event', detail: 'A05 browser detail',
      action: 'Student', deadlineStart: config.startDate, deadlineEnd: config.endDate, weekLabel: 'Week A05', targetRoles: ['STUDENT'],
    }) });
    check(Number.isInteger(created.id), 'Real timeline create persists a generated entry identity');
    await request(`/dashboard/timeline/entries/${created.id}/`, { method: 'PATCH', body: JSON.stringify({
      level: 'P1', title: 'A05 edited browser event', detail: 'A05 edited detail', action: 'Student',
      deadlineStart: config.startDate, deadlineEnd: config.endDate, weekLabel: 'Week A05', targetRoles: ['STUDENT'],
    }) });
    await mount('office', <TimelineManagement onBack={() => {}} onManageSemesters={() => {}} />);
    await until(() => text().includes('A05 edited browser event'));
    check(!document.getElementById('timeline-records-box')!.textContent?.includes('A05 browser event'), 'Timeline management reads the persisted revised title');
    await request(`/dashboard/timeline/entries/${created.id}/`, { method: 'DELETE' });
    await mount('office', <TimelineManagement onBack={() => {}} onManageSemesters={() => {}} />);
    await until(() => button('History')); await click('History');
    await until(() => text().includes('Deleted entry'));
    check(text().includes('Added entry') && text().includes('Edited entry'), 'Management history retains all three real CRUD audits');
    failingPath = '/api/dashboard/timeline/active/';
    await mount('office', <TimelineManagement onBack={() => {}} onManageSemesters={() => {}} />);
    await until(() => button('Retry'));
    check(!text().includes('A05 public milestone'), 'Calendar read failure clears prior event rows');
    failingPath = ''; await click('Retry');
    await until(() => text().includes('A05 public milestone'));
    check(!document.getElementById('timeline-records-box')!.textContent?.includes('A05 edited browser event'), 'Calendar retry keeps deletion and restores remaining persisted entries');
    geometry();
  }
  report({ checks, viewportWidth: innerWidth });
} catch (error) {
  report({ checks, viewportWidth: innerWidth, error: String(error) });
}
