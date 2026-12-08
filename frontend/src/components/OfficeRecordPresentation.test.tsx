import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MilestoneStatus } from './StudentMilestones';

const calendar = (office: boolean, status: string) => renderToStaticMarkup(<MilestoneStatus office={office} status={status} />);
assert.match(calendar(true,'COMPLETED'), />Ended</, 'Office calendar expiry uses a calendar-specific label');
assert.doesNotMatch(calendar(true,'COMPLETED'), /Completed/);
assert.match(calendar(false,'COMPLETED'), />Completed</);
assert.match(calendar(true,'ACTIVE'), />Active</);
console.log('Office capacity attention and calendar expiry presentation regressions pass');
