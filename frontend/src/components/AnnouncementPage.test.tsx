import assert from 'node:assert/strict';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AnnouncementItem } from '../types';
import { AnnouncementList } from './AnnouncementList';
import { AnnouncementPage } from './AnnouncementPage';

const none = () => undefined;
const notice: AnnouncementItem = {
  id: '7', title: 'Thesis format', summary: 'Short...', content: 'First line.\n\nSecond line.', target: 'All Students', priority: 'Info',
  dateCreated: '05 Oct 2026', status: 'Active', createdBy: 'Puan Rohana binti Ismail', publishAt: '2026-10-21T10:00:00+08:00', canManage: true,
};
const page = (changes: Partial<AnnouncementItem> = {}) => renderToStaticMarkup(
  <MemoryRouter>
    <AnnouncementPage item={{ ...notice, ...changes }} onBack={none} onEdit={none} onPublish={none} onRemove={none} onDownload={async () => undefined} />
  </MemoryRouter>,
);
const has = (html: string, button: string) => new RegExp(`<button[^>]*>(?:(?!</button>).)*${button}`, 's').test(html);

const published = page();
assert.match(published, /<h1[^>]*>Thesis format<\/h1>/);
assert.match(published, /First line\.\n\nSecond line\./, 'the whole message shows, with its line breaks');
assert.match(published, /To: All students/);
assert.match(published, /21 Oct 2026, 10:00 am/);
assert.ok(!has(published, 'Edit') && !has(published, 'Publish'), 'a sent announcement is not edited');
assert.match(published, /aria-label="More actions"/);
assert.doesNotMatch(published, /Urgent|Download/);

assert.match(page({ priority: 'Urgent' }), />Urgent</);
assert.ok(has(page({ attachmentName: 'Guidelines.pdf' }), 'Download'));
const draft = page({ status: 'Draft' });
assert.ok(has(draft, 'Edit') && has(draft, 'Publish'));
const scheduled = page({ status: 'Scheduled' });
assert.ok(has(scheduled, 'Edit') && !has(scheduled, 'Publish'));
const expired = page({ status: 'Expired' });
assert.ok(!has(expired, 'Edit'));
assert.match(expired, /aria-label="More actions"/);
const viewOnly = page({ canManage: false, status: 'Draft' });
assert.doesNotMatch(viewOnly, /aria-label="More actions"/);
assert.ok(!has(viewOnly, 'Edit') && !has(viewOnly, 'Publish'), 'only its sender and the office change it');

const list = (view: 'Active' | 'any') => renderToStaticMarkup(
  <AnnouncementList
    items={[notice, { ...notice, id: '8', title: 'Old notice', status: 'Expired', priority: 'Urgent' }]}
    loading={false} error={null} view={view} onView={none} onRetry={none} onOpen={none} onCreate={none}
  />,
);
const first = list('Active');
assert.match(first, /aria-pressed="true"[^>]*>Published<span[^>]*>1<\/span>/);
assert.match(first, /aria-label="Open &quot;Thesis format&quot;"/);
assert.doesNotMatch(first, /Old notice|First line|Puan Rohana|>Status</, 'rows hold the title, audience and date only');
const everything = list('any');
assert.match(everything, /Old notice/);
assert.match(everything, />Status</);

console.log('Announcements: short rows, and one page per announcement');
