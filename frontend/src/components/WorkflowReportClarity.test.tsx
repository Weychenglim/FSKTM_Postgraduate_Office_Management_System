import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as reports from './WorkflowReports';

for (const role of ['Lecturer', 'Programme Coordinator', 'Office Staff/Admin'] as const) {
  const html = renderToStaticMarkup(<reports.WorkflowReports currentUserRole={role} onBack={() => {}} />);
  const dateControls = html.match(/<button\b(?=[^>]*aria-haspopup="dialog")[^>]*>/g) ?? [];
  assert.deepEqual(dateControls.map(control => control.match(/\bid="([^"]+)"/)?.[1]), ['workflow-start-date', 'workflow-end-date']);
  const selects = html.match(/<button\b(?=[^>]*role="combobox")[^>]*>/g) ?? [];
  assert.equal(selects.length, role === 'Office Staff/Admin' ? 2 : 1);
  for (const control of [...dateControls, ...selects]) {
    assert.match(control, /class="[^"]*\bform-control\b/, `${role} filters use the shared visible control`);
  }
  assert.match(html, /data-workspace-filter-card/);
  assert.match(html, /Clear filters/);
  assert.doesNotMatch(html, /Apply filters|Reset filters|Filter changes have not been applied/i);
}

for (const role of ['Lecturer', 'Programme Coordinator', 'Office Staff/Admin'] as const) {
  const html = renderToStaticMarkup(<reports.WorkflowReports currentUserRole={role} onBack={() => {}} />);
  assert.match(html, /Export workflow records/);
  assert.match(html, /current status/i);
  assert.match(html, /Download XLSX/);
  assert.doesNotMatch(html, /Workflow Analytics|Average waiting|Report sections|Reconcile Workflows/);
}

console.log('Export scope and shared role-specific controls pass');
