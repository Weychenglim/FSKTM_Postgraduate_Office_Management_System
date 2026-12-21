import assert from 'node:assert/strict';
import { allowedModulesFor } from '../auth/permissions';
import { SIDEBAR_MENU_ORDER, STUDENT_SIDEBAR_LABELS } from '../constants/navigation';
import { APP_ROUTES, isKnownAppPath } from '../constants/routes';
import { manualSections } from './PolicyPages';

for (const role of ['Office Staff/Admin', 'Programme Coordinator', 'Lecturer', 'Student']) {
  const headings = manualSections(role).map(section => section.heading);
  for (const id of allowedModulesFor(role, SIDEBAR_MENU_ORDER)) {
    const label = (role === 'Student' && STUDENT_SIDEBAR_LABELS[id]) || id;
    assert.ok(headings.includes(label), `${role} manual is missing ${label}`);
  }
  assert.deepEqual(headings.slice(-3), ['Notifications', 'Settings', 'Need help?']);
}

assert.ok(!manualSections('Student').some(section => section.heading === 'Registry Management'));
assert.ok(!manualSections('Programme Coordinator').some(section => section.heading === 'Marks Entry'));
assert.deepEqual(manualSections('Someone else').map(section => section.heading), ['Notifications', 'Settings', 'Need help?']);

for (const path of [APP_ROUTES.privacy, APP_ROUTES.terms, APP_ROUTES.manual]) assert.ok(isKnownAppPath(path));

console.log('policy pages ok');
