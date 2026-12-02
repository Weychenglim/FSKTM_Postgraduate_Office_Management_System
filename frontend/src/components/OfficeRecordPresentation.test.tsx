import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as reports from './WorkflowReports';
import { MilestoneStatus } from './StudentMilestones';
import type { WorkflowReportAttentionItem } from '../types';

const capacity: WorkflowReportAttentionItem = {
  kind: 'LECTURER_CAPACITY', recordType: 'LECTURER_CAPACITY', recordId: 'L001',
  studentId: null, label: 'Dr Example - Supervisor Not Configured', programme: 'Computing',
  waitingDays: null, waitingOn: null, deadlineState: null, dueAt: null,
  capacityRole: 'SUPERVISOR', capacityState: 'NOT_CONFIGURED',
};
assert.equal(typeof reports.ReportAttentionState, 'function', 'Capacity attention has a typed presentation instead of falling through to Overdue - No date');
const state = (item: WorkflowReportAttentionItem) => renderToStaticMarkup(<reports.ReportAttentionState item={item} />);
assert.match(state(capacity), /Not Configured/i);
assert.doesNotMatch(state(capacity), /Overdue|No date/i);
assert.match(state({...capacity, capacityState:'OVER_CAPACITY'}), /Over Capacity/i);
assert.match(state({...capacity, kind:'DEADLINE', dueAt:'2026-10-01', deadlineState:'OVERDUE'}), /Overdue.*2026-10-01/);
assert.doesNotMatch(state({...capacity, kind:'DEADLINE'}), /Overdue/i, 'Missing deadline metadata cannot invent overdue work');
assert.match(state({...capacity, kind:'WAITING', waitingDays:12, waitingOn:'COORDINATOR'}), /12 days.*Coordinator/);

const calendar = (office: boolean, status: string) => renderToStaticMarkup(<MilestoneStatus office={office} status={status} />);
assert.match(calendar(true,'COMPLETED'), />Ended</, 'Office calendar expiry uses a calendar-specific label');
assert.doesNotMatch(calendar(true,'COMPLETED'), /Completed/);
assert.match(calendar(false,'COMPLETED'), />Completed</);
assert.match(calendar(true,'ACTIVE'), />Active</);
console.log('Office capacity attention and calendar expiry presentation regressions pass');
