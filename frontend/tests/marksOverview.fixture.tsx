import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router';
import { MarksOverview } from '../src/components/MarksOverview';
import { MarkSubmissionMonitoring } from '../src/components/MarkSubmissionMonitoring';
import { MarkEntryRecords } from '../src/components/MarkEntryRecords';
import { ListState } from '../src/components/ListState';
import type { EvaluationPeriodOption, MarkRecord } from '../src/types';
import { semesterPeriods, semesterMarkTotals } from '../src/utils/marksOverview';

const results: {name: string; error?: string}[] = [];
const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
const wait = () => new Promise(resolve => setTimeout(resolve, 20));
const until = async (fn: () => unknown) => { for (let i=0;i<100;i++) { if(fn()) return; await wait(); } throw Error('Timed out'); };
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === name);
const period = (id: number, role: 'PANEL'|'SUPERVISOR' = 'SUPERVISOR', status = 'OPEN', semester = 'Semester I') => ({
  id, name: `${role === 'PANEL' ? 'Panel' : 'Supervisor'} assessment ${id}`, semester, semesterId: 1,
  rubricId: id, rubricName: `Rubric ${id}`, evaluatorRoles: [role], lifecycleStatus: status === 'DRAFT' ? 'DRAFT' : status === 'ARCHIVED' ? 'ARCHIVED' : status === 'CLOSED' ? 'CLOSED' : 'PUBLISHED',
  effectiveStatus: status, opensAt: '2026-11-01T09:00:00+08:00', closesAt: '2026-11-20T17:00:00+08:00',
  taskTotals: {total: 10, submitted: 4, overdue: 2, incomplete: 6, supervisor: role === 'SUPERVISOR' ? 10 : 0, panel: role === 'PANEL' ? 10 : 0},
}) as EvaluationPeriodOption;
let periods = [period(1), period(2, 'PANEL')];
let olderPeriods: EvaluationPeriodOption[] = [];
const record = (id: number, periodId: number) => ({ id: `MRK-${id}`, periodId, periodName: `Assessment ${periodId}`, periodLifecycleStatus: 'PUBLISHED', studentId: `S${id}`, studentName: `Student ${id}`, studentInitials: 'S', researchTitle: 'Research', panelMember: 'Lecturer', evaluatorRole: 'SUPERVISOR', semester: 'Semester I', programme: 'Computing', status: 'Not Started', totalMark: null, submittedDate: '-', taskLifecycleStatus: 'ACTIVE' }) as MarkRecord;
window.fetch = async url => {
  const { pathname: path, searchParams } = new URL(String(url), location.origin);
  const semesters = [
    {id:1,label:'Semester I',startsOn:'2026-10-30',endsOn:'2027-06-01',isActive:true,lifecycleStatus:'ACTIVE'},
    {id:2,label:'Semester II',startsOn:'2026-04-01',endsOn:'2026-09-30',isActive:false,lifecycleStatus:'CLOSED'},
    {id:3,label:'Future semester',startsOn:'2099-01-01',endsOn:'2099-06-30',isActive:false,lifecycleStatus:'DRAFT'},
    {id:4,label:'Archived term',startsOn:'2024-01-01',endsOn:'2024-06-30',isActive:false,lifecycleStatus:'ARCHIVED'},
  ];
  const data = path.endsWith('/semesters/') ? semesters : path.endsWith('/periods/') ? searchParams.get('semester') === 'Semester II' ? olderPeriods : periods : path.endsWith('/rubrics/') ? [] : path.endsWith('/marks/') ? [record(1,1), record(2,2)] : {};
  return new Response(JSON.stringify(data), {status: 200, headers: {'Content-Type':'application/json'}});
};
let previewsAsked = 0;
const answer = window.fetch;
window.fetch = async (url, init) => {
  if (!/recipient/.test(String(url))) return answer(url, init);
  previewsAsked += 1;
  return Response.json({totals: {new: 3}, recipients: []});
};
let root: Root | null = null;
let router: ReturnType<typeof createMemoryRouter>;
function Overview() {
  const navigate = useNavigate();
  return <MarksOverview onViewRecords={(status = 'All Records', periodId, semester) => {
    const query = new URLSearchParams({status});
    if(periodId) query.set('period', String(periodId));
    if(semester) query.set('semester', semester);
    navigate(`/records?${query}`);
  }}/>;
}
const mount = async (element = <Overview/>, path='/') => {
  root?.unmount(); root = createRoot(document.getElementById('root')!);
  router = createMemoryRouter([{path:'/', element}, {path:'/records', element:<MarkEntryRecords onBack={() => void router.navigate(-1)} onViewRecordDetail={() => void router.navigate('/detail')}/>}, {path:'/detail',element:<button onClick={() => void router.navigate(-1)}>Back to records</button>}], {initialEntries:[path]});
  root.render(<ListState.Provider value={new Map()}><RouterProvider router={router} useTransitions={false}/></ListState.Provider>); await wait();
};
const scenario = async (name: string, fn: () => Promise<void>) => { try { await fn(); results.push({name}); } catch(error) { results.push({name,error:String(error)}); } };

await scenario('semester totals include simultaneous roles and exclude draft archived and other semesters', async () => {
  const scope = semesterPeriods([period(1), period(2,'PANEL'), period(3,'PANEL','DRAFT'), period(4,'PANEL','ARCHIVED'), period(5,'PANEL','OPEN','Semester II')], 'Semester I');
  check(JSON.stringify(semesterMarkTotals(scope)) === JSON.stringify({total:20,submitted:8,overdue:4}), 'Mixed summary scope');
  periods = [period(1), period(2,'PANEL')]; await mount();
  await until(() => document.querySelectorAll('#monitoring-card tbody tr').length === 2);
  check(document.querySelector('[aria-label="Evaluation tasks: 20"]'), 'Missing semester total');
  check(!document.body.innerText.includes('Summary for one period') && !document.body.innerText.includes('Recent mark records'), 'Repeated content remains');
});
await scenario('each open period is checked for missing tasks once', async () => {
  periods = [{...period(1), taskTotals: {...period(1).taskTotals!, overdue: 0}}];
  await mount(<MarkSubmissionMonitoring periods={periods}/>);
  previewsAsked = 0;
  await mount(<MarkSubmissionMonitoring periods={periods}/>);
  await until(() => document.querySelector('#monitoring-card tbody')?.textContent?.includes('Tasks needed'));
  for (let i = 0; i < 15; i++) await wait();
  check(previewsAsked === 1, `The server was asked ${previewsAsked} times`);
});
await scenario('period monitoring paginates and closed periods are accessible', async () => {
  periods = [...Array.from({length:25}, (_,i) => period(i+1,i%2?'PANEL':'SUPERVISOR')), period(30,'PANEL','CLOSED')];
  await mount(<MarkSubmissionMonitoring periods={periods}/>);
  check(button('Open & scheduled (25)')?.getAttribute('aria-selected') === 'true', 'Current periods not selected');
  check(document.querySelectorAll('tbody tr').length === 10, 'Unbounded rows');
  button('Next')!.click(); await wait(); check(document.body.innerText.includes('Page 2 of 3'), 'Pagination failed');
  button('Closed (1)')!.click(); await wait();
  check(document.querySelectorAll('tbody tr').length === 1 && document.body.innerText.includes('assessment 30'), 'Closed filter failed');
  periods = [period(30,'PANEL','CLOSED')]; await mount(<MarkSubmissionMonitoring periods={periods}/>);
  check(button('Closed (1)')?.getAttribute('aria-selected') === 'true', 'Closed periods not selected by default');
  check(document.body.innerText.includes('assessment 30'), 'Closed records not shown by default');
  button('Open & scheduled (0)')!.click(); await wait();
  check(document.body.innerText.includes('No open or scheduled periods.'), 'Missing current empty state');
});
await scenario('an older semester loads periods absent from the overview list', async () => {
  periods = [period(1), period(2,'PANEL','CLOSED','Legacy term')];
  olderPeriods = [{...period(40, 'PANEL', 'CLOSED', 'Semester II'), assessment: 'P2'}];
  await mount();
  await until(() => document.querySelector('#monitoring-card tbody tr'));
  const picker = document.querySelector<HTMLSelectElement>('select')!;
  check(picker.value === 'Semester I', 'Active semester did not default');
  document.querySelector<HTMLButtonElement>('[aria-describedby="marks-semester-dates"]')!.click();
  await until(() => document.querySelector('[role="listbox"]'));
  const options = [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
  const labels = options.map(option => document.getElementById(option.getAttribute('aria-describedby')!)?.textContent + '/' + option.textContent);
  check(labels.join('|') === 'Current/Semester IActive|Upcoming/Future semesterDraft|Previous/Semester IIClosed|Previous/Archived termArchived|Other semesters/Legacy term', 'Unexpected semester options: ' + labels);
  options[2].click();
  await until(() => document.querySelector('[aria-label="View records for Panel assessment 40"]'));
  const row = document.querySelector('#monitoring-card tbody tr')!;
  check(row.children[1].textContent === 'RP2' && !row.children[0].textContent?.includes('RP2'), 'Assessment is not a separate column');
  check(row.textContent?.includes('6 unsubmitted') && !row.textContent?.includes('Overdue'), 'Closed period status is misleading');
});
await scenario('period link filters records and survives detail return', async () => {
  periods=[period(1),period(2,'PANEL')]; await mount();
  await until(() => document.querySelector('[aria-label="View records for Panel assessment 2"]'));
  (document.querySelector('[aria-label="View records for Panel assessment 2"]') as HTMLButtonElement).click();
  await until(() => document.querySelector('#mark-entry-records-dashboard tbody tr'));
  check(router.state.location.search.includes('period=2'), 'Period not routed');
  check(document.body.innerText.includes('Student 2') && !document.body.innerText.includes('Student 1'), 'Cross-period records leaked');
  const detail = [...document.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === 'View record' || node.getAttribute('aria-label')?.includes('View mark record'));
  if (detail) detail.click(); else await router.navigate('/detail');
  await wait(); button('Back to records')!.click();
  await until(() => document.querySelector('#mark-entry-records-dashboard tbody tr'));
  check(router.state.location.search.includes('period=2') && !document.body.innerText.includes('Student 1'), 'Return lost scope');
});
await scenario('an empty period says No tasks and opens its records', async () => {
  const empty = period(30, 'PANEL', 'CLOSED');
  periods = [{...empty, taskTotals: {...empty.taskTotals, total: 0, submitted: 0, overdue: 0, incomplete: 0, panel: 0}}];
  await mount();
  await until(() => button('View records'));
  const link = button('View records')!;
  check(document.querySelector('#monitoring-card tbody')?.textContent?.includes('No tasks'), 'Empty period label does not explain the missing count');
  link.click();
  await until(() => document.body.textContent?.includes('No mark records yet'));
  check(new URLSearchParams(router.state.location.search).get('period') === '30', 'Empty period did not open its own records');
});
await scenario('overdue metric routes status and semester and clear removes scope', async () => {
  periods = [period(1), period(2, 'PANEL')];
  await mount(); await until(() => document.querySelector('[aria-label="Overdue: 4"]'));
  (document.querySelector('[aria-label="Overdue: 4"]') as HTMLButtonElement).click();
  await until(() => document.querySelector('#mark-entry-records-dashboard'));
  check(new URLSearchParams(router.state.location.search).get('status') === 'Overdue', 'Overdue status lost');
  check(new URLSearchParams(router.state.location.search).get('semester') === 'Semester I', 'Semester lost');
  button('Clear filters')!.click(); await wait();
  const cleared = new URLSearchParams(router.state.location.search);
  check(!cleared.has('period') && !cleared.has('semester') && cleared.get('status') === 'All Records', 'Scope not cleared');
});
window.parent.postMessage({type:'overview-fixture-results',results},location.origin);
