import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { routeForDocument } from '../constants/routes';
import { archiveWarnings, submissionDueLine } from './documentDisplay';

const open = { title: 'RP2 final report', dueAt: '2026-11-20T15:59:00+00:00', version: 1, open: true, student: 'Bella Tan' };
const closed = { ...open, title: 'P1 report', open: false };

assert.equal(submissionDueLine(open), ', due 20 Nov 2026, 11:59 pm');
assert.equal(submissionDueLine(closed), ', due 20 Nov 2026, 11:59 pm (closed)');
assert.equal(submissionDueLine(closed, 2), ', version 1, due 20 Nov 2026, 11:59 pm (closed)');
assert.equal(submissionDueLine({ ...open, version: null }, 2), ', version not confirmed, due 20 Nov 2026, 11:59 pm');

assert.equal(routeForDocument(7), '/files/documents/7');
assert.equal(routeForDocument(7, 1), '/files/documents/7?version=1');
assert.equal(routeForDocument(7, null), '/files/documents/7');

assert.deepEqual(archiveWarnings(undefined), []);
assert.deepEqual(archiveWarnings([]), []);
assert.deepEqual(archiveWarnings([open, closed]), [
  'This file was sent for "RP2 final report", due 20 Nov 2026, 11:59 pm. The submission record for Bella Tan is kept, and Bella Tan can send a new file before the due date.',
  'This file was sent for "P1 report", which is closed. The submission record for Bella Tan is kept.',
]);

const dialogs = readFileSync(resolve(import.meta.dirname, '../components/DocumentDialogs.tsx'), 'utf8');
assert.match(dialogs, /const warnings = archiveWarnings\(document\.submissions\);/);
assert.match(dialogs, /warnings\.length > 0 && \(\s*<div role="alert"/);

const page = readFileSync(resolve(import.meta.dirname, '../components/DocumentPage.tsx'), 'utf8');
assert.match(page, /document\.submissions\.length > 0 &&/);
assert.match(page, /Sent for/);

console.log('A file shows the submission it was sent for, and archiving it warns what happens to the student');
