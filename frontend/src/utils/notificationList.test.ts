import assert from 'node:assert/strict';
import type { NotificationItem } from '../types';
import { categoryOf, detailOf, filterNotifications, inView, receivedDate, receivedMoment } from './notificationList';

const item = (id: string, changes: Partial<NotificationItem> = {}): NotificationItem => ({
  id, title: `Notice ${id}`, service: 'Postgraduate Office', description: 'Staff Document: Marking Rubric', timeAgo: '02 Dec 2026, 02:43 PM',
  priority: 'normal', isUnread: false, isAnnouncement: false, reference: '', recipient: 'Dr. Lim', moduleLabel: 'File Management', ...changes,
});
const notice = item('1', { isAnnouncement: true, isUnread: true, description: 'Please read...', detailedMessage: 'Please read the whole guideline.', moduleLabel: 'Announcement', service: 'Puan Rohana' });
const file = item('2', { isUnread: true });
const panel = item('3', { moduleLabel: 'Panel Appointment', description: 'Amir was recommended.' });
const all = [notice, file, panel];
const ids = (items: NotificationItem[]) => items.map((entry) => entry.id).join('');

assert.equal(ids(filterNotifications(all, 'any', '')), '123');
assert.equal(ids(filterNotifications(all, 'unread', '')), '12');
assert.equal(ids(filterNotifications(all, 'announcements', '')), '1');
assert.equal(ids(filterNotifications(all, 'notifications', '')), '23');
assert.equal(all.filter((entry) => inView(entry, 'unread')).length, 2);

assert.equal(ids(filterNotifications(all, 'any', ' rubric ')), '2');
assert.equal(ids(filterNotifications(all, 'any', 'whole guideline')), '1', 'the full message is searched');
assert.equal(ids(filterNotifications(all, 'any', 'rohana')), '1');
assert.equal(ids(filterNotifications(all, 'any', 'panel app')), '3');
assert.equal(ids(filterNotifications(all, 'unread', 'amir')), '');

assert.equal(categoryOf(notice), 'Announcement');
assert.equal(categoryOf(panel), 'Panel Appointment');
assert.equal(categoryOf(item('4', { moduleLabel: '' })), 'Notification');
assert.equal(detailOf(notice), '', 'an announcement row is its title only');
assert.equal(detailOf(file), 'Staff Document: Marking Rubric');

assert.equal(receivedDate(file), '02 Dec 2026');
assert.equal(receivedMoment(file), '02 Dec 2026, 02:43 pm');
assert.equal(receivedMoment(item('5', { timeAgo: '24 Sep 2026, 11:19 AM' })), '24 Sep 2026, 11:19 am');
assert.equal(receivedMoment(item('6', { timeAgo: '24 Sep 2026, 12:00 AM' })), '24 Sep 2026, 12:00 am');

console.log('Notification list tests passed.');
