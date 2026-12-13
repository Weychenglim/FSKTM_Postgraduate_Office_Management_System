import assert from 'node:assert/strict';
import type { AnnouncementItem } from '../types';
import {
  announcementName,
  announcementPeriod,
  attachmentKind,
  audienceLine,
  filterAnnouncements,
  listDate,
  sortAnnouncements,
} from './announcementList';

const item = (id: string, changes: Partial<AnnouncementItem> = {}): AnnouncementItem => ({
  id, title: `Notice ${id}`, summary: '', content: 'Message', target: 'All Students', priority: 'Info',
  dateCreated: '05 Oct 2026', status: 'Active', createdBy: 'Puan Rohana binti Ismail', ...changes,
});

assert.equal(audienceLine(item('1')), 'All students');
assert.equal(audienceLine(item('1', { target: 'All' })), 'Everyone');
assert.equal(audienceLine(item('1', { audiences: ['All Students', 'Lecturers'] })), 'All students · Lecturers');
assert.equal(
  audienceLine(item('1', { targetProgrammes: ['MASTER OF DATA SCIENCE (COURSEWORK)'], targetIntakes: ['2026/2027 Semester I'] })),
  'Students (Data Science, Semester I 2026/2027)',
);
assert.equal(audienceLine(item('1', { targetStudentCount: 4 })), 'Supervised students (4)');
assert.equal(announcementName(item('1', { title: '  ' })), 'Untitled draft');

// the date shown is when it went out, or when a draft was made
const published = item('2', { publishAt: '2026-10-19T10:00:00+08:00' });
assert.equal(listDate(published), '19 Oct 2026');
assert.equal(listDate(item('3')), '05 Oct 2026');
assert.equal(listDate(item('4', { status: 'Scheduled', publishAt: '2026-12-10T09:00:00+08:00' })), '10 Dec 2026, 09:00 am');
assert.equal(listDate(item('5', { status: 'Draft', publishAt: '2026-12-10T09:00:00+08:00' })), '05 Oct 2026');

assert.equal(announcementPeriod(published), '19 Oct 2026, 10:00 am');
assert.equal(
  announcementPeriod({ ...published, status: 'Expired', expiresAt: '2026-11-22T00:00:00+08:00' }),
  '19 Oct 2026, 10:00 am to 22 Nov 2026, 12:00 am',
);
assert.equal(announcementPeriod(item('5', { status: 'Draft' })), 'Created 05 Oct 2026');
assert.equal(
  announcementPeriod(item('5', { status: 'Draft', publishAt: '2026-12-10T09:00:00+08:00', expiresAt: '2026-12-20T09:00:00+08:00' })),
  'Publishes 10 Dec 2026, 09:00 am, expires 20 Dec 2026, 09:00 am',
);

// newest first by that date, and scheduled ones by what goes out next
const ids = (items: AnnouncementItem[]) => items.map(({ id }) => id).join(' ');
const early = item('early', { publishAt: '2026-10-01T09:00:00+08:00', dateCreated: '30 Oct 2026' });
const late = item('late', { publishAt: '2026-11-01T00:30:00+08:00', dateCreated: '01 Sep 2026' });
const plain = item('plain', { dateCreated: '15 Oct 2026' });
assert.equal(ids(sortAnnouncements([early, plain, late], 'Active')), 'late plain early');
const same = [item('b'), item('a')];
assert.equal(ids(sortAnnouncements(same, 'any')), 'b a', 'one day keeps the order it came in');
const soon = item('soon', { status: 'Scheduled', publishAt: '2026-12-05T09:00:00+08:00' });
const later = item('later', { status: 'Scheduled', publishAt: '2026-12-25T09:00:00+08:00' });
assert.equal(ids(sortAnnouncements([later, soon], 'Scheduled')), 'soon later');

const all = [
  item('s', { title: 'Thesis format' }),
  item('l', { target: 'Lecturers', priority: 'Urgent', createdBy: 'Dr. Azman bin Othman' }),
  item('m', { audiences: ['All Students', 'Lecturers'], status: 'Draft', content: 'Convocation list' }),
];
const found = (changes: Partial<Parameters<typeof filterAnnouncements>[1]>) =>
  ids(filterAnnouncements(all, { view: 'any', audience: 'any', priority: 'any', search: '', ...changes }));
assert.equal(found({}), 's l m');
assert.equal(found({ view: 'Active' }), 's l');
assert.equal(found({ audience: 'Lecturers' }), 'l m');
assert.equal(found({ priority: 'Urgent' }), 'l');
assert.equal(found({ search: ' THESIS ' }), 's');
assert.equal(found({ search: 'convocation' }), 'm');
assert.equal(found({ search: 'azman' }), 'l');
assert.equal(found({ view: 'Draft', search: 'azman' }), '');

assert.equal(attachmentKind('Form.PDF'), 'PDF');
assert.equal(attachmentKind('AI_Use.docx'), 'DOCX');
assert.equal(attachmentKind('notes.txt'), null);

console.log('Announcement list: audience, dates, order and filters');
