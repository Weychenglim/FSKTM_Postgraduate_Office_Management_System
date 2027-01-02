import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SettingsView } from './SettingsView';

const html = renderToStaticMarkup(<SettingsView currentUser={{ id: '5', fullName: 'Test Student', email: 'student@example.com', role: 'Student', phone: '0123456789', department: 'Computing' }} onLogout={() => {}} onUserUpdated={() => {}} onPasswordChanged={() => {}} />);
assert.match(html, /Loading settings/);
assert.doesNotMatch(html, /Announcement alerts|Weekly summary|Urgent notifications always stay on/);
assert.match(html, /Your name and email can only be changed by the Postgraduate Office/);
assert.match(html, /Not available/);
assert.match(html, /signed out on all devices/);
assert.doesNotMatch(html, /Receive important updates by email/);
assert.doesNotMatch(html, /Save Preferences/, 'each switch saves itself');
assert.match(html, /value="0123456789"/);
assert.match(html, /<fieldset disabled/);
console.log('Settings loading safeguards and truthful notification controls passed');
