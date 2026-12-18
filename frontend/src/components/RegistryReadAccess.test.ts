import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canAccessModule } from '../auth/permissions';
import { SIDEBAR_ITEMS } from '../constants/navigation';

const registry = readFileSync(resolve('src/components/StudentRegistry.tsx'), 'utf8');
const record = readFileSync(resolve('src/components/StudentRecordPage.tsx'), 'utf8');
const app = readFileSync(resolve('src/App.tsx'), 'utf8');

assert.equal(canAccessModule('Lecturer', SIDEBAR_ITEMS.REGISTRY), true);
assert.equal(canAccessModule('Programme Coordinator', SIDEBAR_ITEMS.REGISTRY), true);
assert.equal(canAccessModule('Student', SIDEBAR_ITEMS.REGISTRY), false);
assert.match(app, /readOnly=\{currentUser\.role !== 'Office Staff\/Admin'\}/);

for (const guarded of [
  /\{!readOnly && \(\s*<PortalButton[\s\S]{0,600}Register New Students/,
  /currentView === 'register' && !readOnly/,
]) {
  assert.match(registry, guarded, `write action is not hidden from read-only users: ${guarded}`);
}
for (const guarded of [
  /actions=\{readOnly \? undefined : \(\s*<div className="flex items-center gap-2">\s*<PortalButton icon=\{Pencil\} disabled=\{student\.expectedCompletionEstimate === undefined\} onClick=\{openEditor\}>Edit details/,
  /const menu = !readOnly && student\.accountStatus === 'Verified'/,
  /\{readOnly \? \(((?:(?!PortalButton)[\s\S]){0,700})\) : \(\s*<>\s*<StudentStatusCards[\s\S]{0,700}<StudentStatusActions[\s\S]{0,1600}Send password reset link[\s\S]{0,800}Reactivate account/,
  /\{!readOnly && \(\s*<>\s*<DialogShell\s+title="Edit details"/,
]) {
  assert.match(record, guarded, `write action is not hidden from read-only users: ${guarded}`);
}
assert.match(registry, /<StudentRecordPage[\s\S]{0,200}readOnly=\{readOnly\}/, 'the record page gets the read-only flag');

assert.match(registry, /if \(e\.target\.value\.trim\(\) && statusView !== 'All'\) setStatusView\('All'\);/, 'a search looks across every tab');

const staffForm = readFileSync(resolve('src/components/StaffAccountForm.tsx'), 'utf8');
const staffPage = readFileSync(resolve('src/components/StaffAccountPage.tsx'), 'utf8');
const staffDialogs = readFileSync(resolve('src/components/StaffAccountDialogs.tsx'), 'utf8');
assert.match(staffForm, /role === 'Lecturer' && \(\s*<Field id=\{id\('programme'\)\} label="Programme \(optional\)"/);
assert.match(staffForm, /role === 'Lecturer' && programme \? \{ programme \}/);
assert.match(staffForm, /\? \{ role, lecturerId, programme, sendActivation: sendNow \}/, 'a coordinator account is made from a lecturer');
assert.match(staffPage, /\{lecturerLike && \(\s*<div[^>]*>\s*<div>\s*<p[^>]*>\{account\.role === 'Programme Coordinator' \? 'Programme they coordinate' : 'Programme'\}/);
assert.match(staffDialogs, /if \(!coordinator\) return;/, 'a lecturer programme needs no approvals check');

assert.match(registry, /summariseRegistry\(students\)/);
assert.match(registry, /value: NO_SUPERVISOR, label: 'No supervisor yet'/);
for (const fabricated of [
  '1248 +',
  '982 +',
  'inactiveStudentsMetric = 145',
  '39 +',
  'Wey Cheng',
  'Graduation Thesis Submission Logged',
  'PhD (CS)',
  'Master (SE)',
  '"25/2026"',
  'Intake Semester 1 2025',
]) {
  assert.ok(!registry.includes(fabricated), `fabricated registry content returned: ${fabricated}`);
}

console.log('Registry read access and content checks passed.');
