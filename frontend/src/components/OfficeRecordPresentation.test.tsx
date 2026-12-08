import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as dossier from './StudentProgressDossier';

assert.equal(typeof dossier.DossierCalendarStatus, 'function', 'Office calendar expiry uses a calendar-specific label');
const calendar = (role: 'Office Staff/Admin'|'Lecturer'|'Student', status: string) => renderToStaticMarkup(<dossier.DossierCalendarStatus currentUserRole={role} status={status} />);
assert.match(calendar('Office Staff/Admin','COMPLETED'), />Ended</);
assert.doesNotMatch(calendar('Office Staff/Admin','COMPLETED'), /Completed/);
assert.match(calendar('Lecturer','COMPLETED'), />Completed</);
assert.match(calendar('Student','COMPLETED'), />Completed</);
assert.match(calendar('Office Staff/Admin','ACTIVE'), />Active</);
console.log('Office calendar expiry presentation regressions pass');
