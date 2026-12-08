import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as reports from './WorkflowReports';
import * as reconciliation from './WorkflowReconciliationCentre';
import type { ReconciliationIssue } from '../types';
import { APP_ROUTES } from '../constants/routes';
import { ListState } from './ListState';

assert.equal(typeof reconciliation.humanizeReconciliationLabel, 'function', 'Reconciliation camelCase keys remain readable');
assert.equal(reconciliation.humanizeReconciliationLabel('capacityPlanId'),'Capacity Plan ID');
assert.equal(reconciliation.humanizeReconciliationLabel('hasSupervisorRole'),'Has Supervisor Role');
assert.equal(reconciliation.humanizeReconciliationLabel('CAPACITY_PLAN_MISSING'),'Capacity Plan Missing');
assert.equal(typeof reconciliation.reconciliationOwningRoute, 'function', 'Known capacity review cases have a safe owning destination');
const issue = {issueType:'CAPACITY_PLAN_INCOMPLETE', navigation:{targetModule:'DASHBOARD',recordType:'CAPACITY_PLAN',recordId:'9'}} as ReconciliationIssue;
assert.equal(reconciliation.reconciliationOwningRoute(issue), APP_ROUTES.dashboardLecturerCapacity);
assert.equal(reconciliation.reconciliationOwningRoute({...issue,issueType:'UNRECOGNISED'}),null);
assert.equal(reconciliation.reconciliationOwningRoute({...issue,issueType:'OTHER',navigation:{targetModule:'MARKS',recordType:'MARK_TASK',recordId:'7'}}),APP_ROUTES.marks);
assert.equal(reconciliation.reconciliationOwningRoute({...issue,currentState:{semesterId:4}}),`${APP_ROUTES.dashboardLecturerCapacity}?semester=4`,'Review capacity retains a known semester');

const memory = new Map<string, unknown>([
  ['OfficeWorkflowReports:filters',{semester:'all',startDate:'2026-09-01'}],
  ['OfficeWorkflowReports:draftFilters',{semester:'all',startDate:'2026-10-01'}],
]);
const reportView = (role:'Office Staff/Admin'|'Lecturer') => renderToStaticMarkup(<ListState.Provider value={memory}><reports.WorkflowReports currentUserRole={role} onBack={()=>{}} /></ListState.Provider>);
assert.match(reportView('Office Staff/Admin'),/value="2026-09-01"/,'Returning Office report restores the latest filter selection');
assert.doesNotMatch(reportView('Office Staff/Admin'),/Apply filters|Filter changes have not been applied/);
assert.doesNotMatch(reportView('Lecturer'),/2026-09-01|2026-10-01/,'Other roles do not read Office report state');
console.log('Office export return filters, reconciliation labels and owning destinations pass');
