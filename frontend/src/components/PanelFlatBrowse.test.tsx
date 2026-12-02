import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { PanelBrowse, filterPanelBrowse } from './PanelBrowse';
import { ListState } from './ListState';
import type { PanelPresentation } from '../utils/panelPresentation';

const active: PanelPresentation = {
  id: 1, studentId: 'PG1', studentName: 'Student One', programme: 'Computing', proposedTopic: 'Research',
  recommendedMember: 'Dr Panel', recommendedMemberId: 'L1', status: 'APPROVED', submittedDate: '01 Oct 2026',
  appointmentDate: '2026-10-01', appointmentLifecycle: { appointmentId: 1, status: 'ACTIVE', endOutcome: null, endReason: null, endedAt: null, endedBy: null, supersedesAppointmentId: null, replacementAppointmentId: null },
};
const ended: PanelPresentation = { ...active, id: 2, studentName: 'Former Student', appointmentLifecycle: { ...active.appointmentLifecycle!, appointmentId: 2, status: 'ENDED', endOutcome: 'REPLACED', endedAt: '2026-10-18T04:00:00Z' } };

test('every Panel context retains explicit history controls and visible common filters', () => {
  for (const appointments of [false, true]) {
    const html = render(<PanelBrowse scope={`flat-${appointments}`} title="Panel records" records={[active, ended]} appointments={appointments} onOpen={() => {}} />);
    assert.match(html, appointments ? /aria-label="Appointment views"/ : /aria-label="Request views"/);
    assert.match(html, appointments ? />Past</ : />History/);
    assert.doesNotMatch(html, /More filters/);
    if(appointments) assert.doesNotMatch(html,/All statuses|All semesters/,'Current assignments use the short roster filters');
    else {
      assert.match(html,/Semester/);
      assert.ok(html.indexOf('Programme<') < html.indexOf('Status<'));
    }
    assert.doesNotMatch(html,/You are the appointed Panel member/,'Shared staff views must not describe all programme appointments as the viewer’s own');
  }
});

test('Lecturer request filters match Supervisor while distinguishing Panel replacement from nomination',()=>{
  const nomination:PanelPresentation={...active,status:'SUBMITTED_TO_PANEL'};
  const replacement:PanelPresentation={...nomination,id:2,studentName:'Replacement student',replacesAppointmentId:10};
  const memory = new Map<string, unknown>([['PanelBrowse:lecturer-reviews:type','replacement'],['PanelBrowse:lecturer-reviews:programme','Old programme']]);
  const html=render(<ListState.Provider value={memory}><PanelBrowse scope="lecturer-reviews" title="Appointment requests"
    records={[nomination,replacement]} requestViewForRecord={()=>'requests'} onOpen={()=>{}}/></ListState.Provider>);
  for(const label of ['Find a request','Semester','Request type','Status','Submitted on or after','Clear filters']) assert.ok(html.includes(label),label);
  assert.doesNotMatch(html,/All programmes|Sort by|Student One/);
  assert.match(html,/Replacement student/);
});

test('assignment history shows ending date and outcome while active assignments stay out', () => {
  const memory = new Map<string, unknown>([['PanelBrowse:flat-history:view', 'history'],['PanelBrowse:flat-history:sort','name']]);
  const html = render(<ListState.Provider value={memory}><PanelBrowse scope="flat-history" title="My Panel students" records={[active, ended]} appointments onOpen={() => {}} /></ListState.Provider>);
  assert.match(html, /Former Student/);
  assert.doesNotMatch(html, /Student One/);
  assert.match(html, /18 Oct 2026/);
  assert.match(html, /Replaced/);
  assert.match(html, /Ended on/);
  assert.match(html, /Ended on or after|Recently ended/);
  assert.match(html, /Oldest endings first/);
  assert.doesNotMatch(html, /Student name|Appointment date on or after/);
  assert.doesNotMatch(html, /These assignments have ended/);
  assert.equal(filterPanelBrowse([active, ended], { view: 'requests', appointments: true }).length, 1);
});

test('past assignments sort and filter by ending date, including the Malaysia date boundary',()=>{
  const early={...ended,id:3,appointmentDate:'2026-10-17',appointmentLifecycle:{...ended.appointmentLifecycle!,endedAt:'2026-10-17T15:00:00Z'}};
  const late={...ended,id:4,appointmentDate:'2026-09-01',appointmentLifecycle:{...ended.appointmentLifecycle!,endedAt:'2026-10-17T18:00:00Z'}};
  const missing={...ended,id:5,appointmentLifecycle:{...ended.appointmentLifecycle!,endedAt:null}};
  const ids=(sort:string,from?:string)=>filterPanelBrowse([missing,early,late],{view:'history',appointments:true,sort,from}).map(row=>row.id);
  assert.deepEqual(ids('newest'),[4,3,5]);
  assert.deepEqual(ids('oldest'),[3,4,5]);
  assert.deepEqual(ids('newest','2026-10-18'),[4]);
});

test('final Panel request history has one outcome table without a waiting column',()=>{
  const html=render(<PanelBrowse scope="final-outcomes" title="Panel requests" records={[active]} view="history" onOpen={()=>{}}/>);
  assert.equal((html.match(/<table/g)||[]).length,1);
  assert.match(html,/<th[^>]*>Outcome<\/th>/);
  assert.doesNotMatch(html,/Waiting at this stage|Current stage|Final request outcomes/);
});
test('Panel requests keep reviewable rows first within the default waiting sort',()=>{
  const tracking:PanelPresentation={...active,id:6,studentName:'Tracking request',status:'PENDING_COORDINATOR',waitingDays:20};
  const review:PanelPresentation={...active,id:7,studentName:'Reviewable request',status:'SUBMITTED_TO_PANEL',waitingDays:1};
  const html=render(<PanelBrowse scope="priority-requests" title="Panel requests" records={[tracking,review]} canReview={row=>row.status==='SUBMITTED_TO_PANEL'} onOpen={()=>{}}/>);
  assert.equal((html.match(/<table/g)||[]).length,1);
  assert.ok(html.indexOf('Reviewable request')<html.indexOf('Tracking request'));
  assert.match(html,/Review request/);
});

test('staff History uses recorded outcomes and Malaysia dates for the date filter',()=>{
  const replacement:PanelPresentation={...active, submittedAt:'2026-09-01T00:00:00Z',
    coordinatorDecisionAt:'2026-10-11T20:00:00Z', replacesAppointmentId:10};
  const missing:PanelPresentation={...active,id:2,studentName:'Missing outcome date',replacementReason:'Legacy note'};
  const html=render(<PanelBrowse scope="office-requests" title="Appointment requests" records={[replacement,missing]} view="history" onOpen={()=>{}}/>);
  assert.match(html,/Outcome on or after/);
  assert.match(html,/Recently recorded/);
  assert.match(html,/Oldest first/);
  assert.match(html,/<th[^>]*>Panel member<\/th>/);
  assert.match(html,/<th[^>]*>Outcome recorded<\/th>/);
  assert.match(html,/12 Oct 2026/);
  assert.match(html,/Panel replacement/);
  assert.match(html,/Panel nomination/);
  assert.match(html,/Not recorded/);
  assert.doesNotMatch(html,/Waiting at this stage|01 Sep 2026/);
  assert.deepEqual(filterPanelBrowse([replacement,missing],{view:'history',outcomeDates:true,from:'2026-10-12'}).map(row=>row.id),[1]);
});
