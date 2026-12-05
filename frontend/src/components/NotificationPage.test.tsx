import assert from 'node:assert/strict';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import type { NotificationItem } from '../types';
import { NotificationList } from './NotificationList';
import { NotificationPage } from './NotificationPage';

const none = () => undefined;
const notice: NotificationItem = {
  id: '7', title: 'Thesis format', service: 'Puan Rohana binti Ismail', description: 'First...', detailedMessage: 'First line.\n\nSecond line.',
  timeAgo: '21 Oct 2026, 10:00 AM', priority: 'medium', isUnread: true, isAnnouncement: true, reference: 'ANN-222', recipient: 'Dr. Lim',
  moduleLabel: 'Announcement', announcementId: '222', attachmentName: null,
};
const file: NotificationItem = {
  ...notice, id: '8', title: 'Dr. Azman shared a file with you', description: 'Staff Document: Marking Rubric', isUnread: false, isAnnouncement: false,
  moduleLabel: 'File Management', announcementId: null,
};
const page = (changes: Partial<NotificationItem> = {}) => renderToStaticMarkup(
  <MemoryRouter><NotificationPage item={{ ...notice, ...changes }} onBack={none} onDownload={async () => undefined} /></MemoryRouter>,
);

const opened = page();
assert.match(opened, /<h1[^>]*>Thesis format<\/h1>/);
assert.match(opened, /Puan Rohana binti Ismail/);
assert.match(opened, /21 Oct 2026, 10:00 am/);
assert.match(opened, /First line\.\n\nSecond line\./);
assert.doesNotMatch(opened, /ANN-222|Reference|generated automatically|Medium|Urgent|Download/);
assert.match(page({ priority: 'high' }), />Urgent</);
assert.match(page({ attachmentName: 'Guidelines.pdf' }), /Guidelines\.pdf.*Download/s);

const list = (items: NotificationItem[], state: { loading?: boolean; error?: string } = {}) => renderToStaticMarkup(
  <NotificationList items={items} loading={state.loading ?? false} error={state.error ?? null} onBack={none} onRetry={none} onOpen={none} onToggleRead={none} onMarkAllRead={none} />,
);
const rows = list([notice, file]);
assert.match(rows, /aria-pressed="true"[^>]*>All<span[^>]*>2<\/span>/);
assert.match(rows, />Unread<span[^>]*>1<\/span>/);
assert.match(rows, /aria-label="Mark &quot;Thesis format&quot; as read"/);
assert.match(rows, /aria-label="Mark &quot;Dr\. Azman shared a file with you&quot; as unread"/);
assert.match(rows, /aria-label="Open &quot;Thesis format&quot;"/);
assert.match(rows, /Staff Document: Marking Rubric/);
assert.doesNotMatch(rows, /First\.\.\.|Puan Rohana/, 'an announcement row is its title, category and date');
assert.match(rows, /Mark all as read/);
assert.doesNotMatch(list([file]), /Mark all as read/, 'nothing left to mark');
assert.match(list([]), /No notifications\./);
assert.match(list([], { loading: true }), /Loading notifications/);
assert.match(list([file], { loading: true }), /Dr\. Azman/, 'a reload keeps the rows on screen');
assert.match(list([], { error: 'Offline' }), /Offline/);

console.log('Notifications: short rows, and one page per announcement');
