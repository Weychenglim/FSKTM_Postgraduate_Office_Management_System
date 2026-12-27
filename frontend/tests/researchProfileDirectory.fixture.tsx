import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {MemoryRouter, useLocation, useNavigate} from 'react-router';
import {LecturerResearchWorkspace} from '../src/components/LecturerResearchWorkspace';
import {LecturerSupervisorAppointments} from '../src/components/LecturerSupervisorAppointments';
import {StaffResearchWorkspace} from '../src/components/StaffResearchWorkspace';
import {researchProfileDirectorySearch} from '../src/utils/supervisorWorkspace';

const container = document.getElementById('root')!;
const results: {name: string; error: string | null}[] = [];
const check = (value: unknown, message: string) => {if (!value) throw new Error(message);};
const until = async (predicate: () => unknown) => {
  for (let i = 0; i < 120; i++) {if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10));}
  throw new Error(`Timed out: ${container.textContent?.slice(0, 400)}`);
};
let root: Root | null = null;
let calls: URL[] = [];
let fail = false;
let currentSearch = '';
let browserBack: () => void;
const students = Array.from({length: 137}, (_, index) => ({id: index + 1, name: `Student ${String(index).padStart(3, '0')}`, matricNo: `MAT-${index}`, programme: index % 2 ? 'Computing' : 'Data Science', title: `Research title ${index}`}));
students[0].title = 'An explainable artificial intelligence framework for evaluating postgraduate research progress across multidisciplinary programmes';
function Fixture({role}: {role: 'Lecturer' | 'Office Staff/Admin' | 'Programme Coordinator'}) {
  const navigate = useNavigate();
  browserBack = () => { void navigate(-1); };
  const {pathname, search} = useLocation();
  currentSearch = search;
  if (pathname === '/supervisor-appointments/research-changes') {
    if (role === 'Lecturer') return <LecturerSupervisorAppointments routeView="research"
      onNavigateToResearchProfile={() => navigate(pathname + '/profile' + researchProfileDirectorySearch(search))} />;
    return <StaffResearchWorkspace role={role} routeView="list" onNavigateToProfile={() => navigate(pathname + '/profile' + search)} />;
  }
  return <LecturerResearchWorkspace role={role} routeView="profile" hideHeader />;
}
async function mount(query = '', role: 'Lecturer' | 'Office Staff/Admin' | 'Programme Coordinator' = 'Office Staff/Admin', fromRecords = false, emptyDirectory = false) {
  root?.unmount(); calls = []; fail = false;
  window.fetch = async input => {
    const url = new URL(String(input), location.origin); calls.push(url);
    if (url.pathname.endsWith('/supervisor/requests/') || url.pathname.endsWith('/supervisor/supervisees/')) return Response.json([]);
    if (url.pathname.endsWith('/supervisor/my-workload/')) return Response.json(null);
    if (url.pathname.endsWith('/profiles/')) {
      if (fail) return Response.json({error: 'Directory unavailable'}, {status: 500});
      const q = (url.searchParams.get('q') || '').toLowerCase();
      let rows = emptyDirectory ? [] : students.filter(row => `${row.name} ${row.matricNo} ${row.title}`.toLowerCase().includes(q) && (!url.searchParams.get('programme') || row.programme === url.searchParams.get('programme')));
      if (url.searchParams.get('sort') === 'name_desc') rows = [...rows].reverse();
      const size = Number(url.searchParams.get('size') || 10), total = rows.length, pageCount = Math.max(1, Math.ceil(total / size));
      const page = Math.min(Number(url.searchParams.get('page') || 1), pageCount);
      return Response.json({students: rows.slice((page - 1) * size, page * size), programmes: ['Computing', 'Data Science'], pagination: {total, page, pageSize: size, pageCount}});
    }
    const id = Number(url.searchParams.get('studentId'));
    const student = students.find(row => row.id === id)!;
    if (url.pathname.endsWith('/options/')) return Response.json({
      students: student ? [student] : url.searchParams.get('selectedOnly') === 'true' ? [] : students,
      programmes: [], profile: student ? {studentId: id, title: student.title, abstract: 'Saved abstract', programme: student.programme, revision: 0} : null,
      canSubmitResearch: false, canCorrect: false, canTransfer: false,
    });
    const requests = role === 'Lecturer' && fromRecords ? students.flatMap(row => {
      const before = {title:row.title,abstract:'Saved abstract',programme:row.programme};
      return [false,true].map(history => ({
        id:row.id+(history?1000:0), studentId:row.id, studentName:row.name, matricNo:row.matricNo,
        kind:'RESEARCH',status:history?'APPROVED':'PENDING_SUPERVISOR',createdAt:'2026-10-02T00:00:00Z',
        before,after:{...before,abstract:'Proposed abstract'},canDecide:!history,canCancel:false,events:[],
      }));
    }) : [];
    return Response.json({requests, revisions: []});
  };
  root = createRoot(container);
  root.render(<MemoryRouter initialEntries={['/supervisor-appointments/research-changes' + (fromRecords ? '' : '/profile') + query]}><Fixture role={role}/></MemoryRouter>);
  await until(() => fromRecords ? button('Research profiles')?.matches(':enabled') : !!container.querySelector('table') || container.querySelector('[role="status"] h3')?.textContent === 'No research profiles available');
}
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(node => node.textContent === text)!;
function input(value: string) {
  const field = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  field.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', {bubbles: true}));
}
async function scenario(name: string, run: () => Promise<void>) {
  try {await run(); results.push({name, error: null});} catch (error) {results.push({name, error: String(error)});}
}
function checkTableHeading(label: string) {
  const section = container.querySelector(`section[aria-label="${label}"]`)!;
  const header = section.querySelector('header')!;
  const title = header.querySelector('h2')!;
  const filters = section.querySelector('[data-workspace-filter-card]')!;
  const gap = filters.getBoundingClientRect().top - title.getBoundingClientRect().bottom;
  check(!header.querySelector('p'), `${label}: table heading still includes helper text`);
  check(Math.abs(gap - 22) <= 1, `${label}: expected a 22px title-to-filter gap, got ${gap}px`);
}
if (new URLSearchParams(location.search).has('preview')) {
  students[0].name = 'Aisyah Nur Farhana binti Abdullah';
  students[1].name = 'Muhammad Danish Hakim';
  students[2].name = 'Tan Wei Ming';
  await mount();
} else {
await scenario('Office Research records has a readable directory action aligned with the heading', async () => {
  await mount('?view=history&sort=newest', 'Office Staff/Admin', true);
  await until(() => container.querySelector('section[aria-label="Research change requests"] [data-workspace-filter-card]'));
  checkTableHeading('Research change requests');
  const action = button('Research profiles');
  const rect = action.getBoundingClientRect();
  const heading = container.querySelector('h1')!.getBoundingClientRect();
  check(rect.height >= 44 && rect.right <= innerWidth && action.querySelector('svg'), 'Directory action is cramped or clipped');
  check(getComputedStyle(action).textTransform === 'none', 'Directory action label must use sentence case');
  check(innerWidth >= 768 ? Math.abs(heading.bottom - rect.bottom) <= 1 : rect.top > heading.bottom, 'Directory action is detached from the heading');
  action.click();
  await until(() => container.querySelector('table[aria-label="Student research profiles"]'));
  checkTableHeading('Research profile directory');
  if (innerWidth >= 1024) {
    const header = container.querySelector('table[aria-label="Student research profiles"] thead tr')!;
    check(getComputedStyle(header).backgroundColor === 'rgba(0, 0, 0, 0)', 'The directory header should use the table card background');
  }
  check(new URLSearchParams(currentSearch).get('view') === 'history', 'Directory action lost request history context');
});
await scenario('directory uses bounded reads and explicit student actions for every staff role', async () => {
  for (const role of ['Office Staff/Admin', 'Programme Coordinator', 'Lecturer'] as const) {
    await mount('', role);
    check(container.querySelector('table[aria-label="Student research profiles"]'), `${role}: directory missing`);
    check(container.querySelectorAll('tbody tr').length === 10, 'Default page must have ten rows');
    check(container.textContent?.includes('137 students'), 'Total missing');
    check(calls.length === 1 && calls[0].pathname.endsWith('/profiles/'), 'Directory must not fetch full options or requests');
    check(container.querySelector('button[aria-label="View research profile for Student 000"]'), 'Explicit accessible action missing');
  }
});
await scenario('Lecturer searches Requests and History across 137 students without loading a student dropdown', async () => {
  await mount('?view=requests&student=2', 'Lecturer', true);
  const results = () => container.querySelector('table[aria-label="Research change request records"]');
  await until(() => !!results());
  const action = button('Research profiles');
  const pageHeader = container.querySelector('h1')!.parentElement!.parentElement!;
  const listHeader = container.querySelector('section[aria-label="Research change requests"] header')!;
  check(pageHeader.contains(action) && !listHeader.contains(action), 'Research profiles competes with the request tabs');
  const title=listHeader.querySelector('h2')!;
  check(title.scrollWidth<=title.clientWidth+1, 'Research change title is clipped');
  check(listHeader.querySelector('[aria-label="Request views"]'), 'The request toggle moved out of the card');
  check(action.getBoundingClientRect().height >= 44 && action.getBoundingClientRect().right <= innerWidth, 'Research profiles does not fit the page header');
  check(container.querySelectorAll('[data-workspace-filter-card] input[type="search"]').length === 1, 'Expected a single search field');
  check(!container.querySelector('[data-workspace-filter-card] [role="combobox"]'), 'Student dropdown remains');
  const options = calls.find(url => url.pathname.endsWith('/options/'));
  check(options?.searchParams.get('selectedOnly') === 'true' && !options.searchParams.has('studentId'), 'Requests fetched the student roster or used the removed filter');
  check(!calls.some(url => url.searchParams.has('studentId')), 'Legacy student query still filters the request list');
  input('MAT-136');
  await until(() => results()?.textContent?.includes('MAT-136'));
  check(results()?.querySelectorAll('tbody tr').length === 1, 'Matric search did not find the one matching request');
  button('History').click();
  await until(() => results()?.textContent?.includes('Approved'));
  check(results()?.textContent?.includes('MAT-136'), 'History lost the matric search');
  input('student 135');
  await until(() => results()?.textContent?.includes('MAT-135'));
  button('Research profiles').click();
  await until(() => !!container.querySelector('table[aria-label="Student research profiles"]'));
  check(calls.some(url => url.pathname.endsWith('/profiles/') && url.searchParams.get('size') === '10'), 'Research profiles did not open the paged directory');
  browserBack();
  await until(() => results()?.textContent?.includes('MAT-135'));
  check(new URLSearchParams(currentSearch).get('view') === 'history', 'Directory return lost History');
  button('Clear filters').click();
  await until(() => results()?.querySelectorAll('tbody tr').length === 10);
  check(new URLSearchParams(currentSearch).get('view') === 'history', 'Clear filters changed the view');
});
await scenario('search queries all records and resets page without losing focus', async () => {
  await mount('?profilePage=5'); input('MAT-136');
  await until(() => container.textContent?.includes('Student 136'));
  check(container.querySelectorAll('tbody tr').length === 1, 'Search must reach beyond current page');
  check(document.activeElement === container.querySelector('input[type="search"]'), 'Search lost focus during fetch');
  check(!new URLSearchParams(currentSearch).has('profilePage'), 'Search must reset page');
});
await scenario('filter sort and size are applied on the server and survive profile navigation', async () => {
  await mount('?view=history&sort=newest&profileProgramme=Computing&profileSort=name_desc&profileSize=25&profilePage=2');
  check(container.querySelectorAll('tbody tr').length === 25, 'Page size not applied');
  check(container.querySelector('tbody')?.textContent?.includes('Student 085'), 'Sort/filter/page mismatch');
  container.querySelector<HTMLButtonElement>('tbody button')!.click();
  await until(() => container.textContent?.includes('Saved abstract'));
  check(calls.some(url => url.searchParams.get('selectedOnly') === 'true'), 'Detail still downloads full selector');
  check(container.textContent?.includes('Student 085') && container.textContent?.includes('MAT-85'), 'Selected student identity missing');
  check(!container.querySelector('select option[value="137"]'), 'Full selector must be removed');
  browserBack();
  await until(() => !!container.querySelector('table'));
  check(container.querySelector('tbody')?.textContent?.includes('Student 085'), 'Return lost directory context');
  check(new URLSearchParams(currentSearch).get('sort') === 'newest', 'Directory changed request history context');
});
await scenario('pagination moves forward and clear filters recovers from empty search', async () => {
  await mount(); button('Next').click(); await until(() => container.querySelector('tbody')?.textContent?.includes('Student 010'));
  input('no such student'); await until(() => container.textContent?.includes('No matching students'));
  button('Clear filters').click(); await until(() => container.querySelectorAll('tbody tr').length === 10);
  check(container.querySelector('tbody')?.textContent?.includes('Student 000'), 'Reset should return to first page');
  await mount('', 'Programme Coordinator', false, true);
  check(!container.querySelector('tbody button') && !container.textContent?.includes('Select a student'), 'A genuinely empty directory must not offer a student selection');
});
await scenario('errors offer retry and do not leave stale student rows actionable', async () => {
  await mount(); fail = true; button('Next').click(); await until(() => container.textContent?.includes('Directory unavailable'));
  check(!container.querySelector('tbody button'), 'Stale profile action remained visible');
  fail = false; button('Retry').click(); await until(() => !!container.querySelector('tbody button'));
});
await scenario('return to students restores directory search and selected identity is never a dropdown', async () => {
  await mount('?profileQ=MAT-136');
  check(container.querySelectorAll('tbody tr').length === 1, 'Saved search not restored');
  container.querySelector<HTMLButtonElement>('tbody button')!.click(); await until(() => container.textContent?.includes('Saved abstract'));
  check(!container.querySelector('label')?.textContent?.includes('Select a student'), 'Profile selector retained');
  browserBack(); await until(() => !!container.querySelector('table'));
  check(container.querySelector<HTMLInputElement>('input[type="search"]')?.value === 'MAT-136', 'Return lost search');
});
await scenario('long research titles fit and desktop table becomes labelled mobile rows', async () => {
  await mount();
  check(document.documentElement.scrollWidth <= window.innerWidth, 'Page overflows horizontally');
  const table = container.querySelector('table')!;
  check(table.scrollWidth <= table.clientWidth + 1, 'Table content overflows');
  const header = table.querySelector('thead')!;
  check(getComputedStyle(header).display === (window.innerWidth >= 1024 ? 'table-header-group' : 'none'), 'Responsive header mismatch');
  const label = table.querySelector('tbody tr td:nth-child(3) span')!;
  check(getComputedStyle(label).display === (window.innerWidth >= 1024 ? 'none' : 'block'), 'Mobile row label mismatch');
});
root?.unmount(); parent.postMessage({type:'research-directory-results', width:innerWidth, results},location.origin);
}
