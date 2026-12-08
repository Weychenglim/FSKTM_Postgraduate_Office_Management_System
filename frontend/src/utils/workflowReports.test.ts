import assert from 'node:assert/strict';
import { buildWorkflowReportQuery } from './workflowReports';

assert.equal(
  buildWorkflowReportQuery({
    startDate: '2026-07-01',
    endDate: '2026-07-31',
    programme: 'Master of AI',
  }),
  '?startDate=2026-07-01&endDate=2026-07-31&programme=Master+of+AI',
);
assert.equal(buildWorkflowReportQuery({ startDate: '', endDate: '', programme: '' }), '');

console.log('Workflow export query tests passed');
