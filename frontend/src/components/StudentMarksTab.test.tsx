import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudentMarksTab } from './StudentMarksTab';

const html = renderToStaticMarkup(<StudentMarksTab office onNavigate={() => {}} marks={{
  summaryStatus: 'SUBMITTED', completionRate: 100,
  tasks: [{
    targetModule: 'MARKS', recordType: 'MARK_TASK', period: 'Review', semester: 'Semester I',
    status: 'SUBMITTED', taskLifecycleStatus: 'RETIRED', dueAt: null,
    daysUntilDue: null, deadlineState: 'COMPLETED',
  }],
}} />);
assert.match(html, />Submitted</);
assert.match(html, /Assignment ended/);
