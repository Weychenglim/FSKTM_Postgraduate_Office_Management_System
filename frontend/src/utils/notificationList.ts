import type { NotificationItem } from '../types';

export type NotificationView = 'any' | 'unread' | 'announcements' | 'notifications';

export const NOTIFICATION_VIEWS: readonly NotificationView[] = ['any', 'unread', 'announcements', 'notifications'];

export const VIEW_LABEL: Record<NotificationView, string> = {
  any: 'All',
  unread: 'Unread',
  announcements: 'Announcements',
  notifications: 'Notifications',
};

export const EMPTY_TEXT: Record<NotificationView, string> = {
  any: 'No notifications.',
  unread: 'No unread notifications.',
  announcements: 'No announcements.',
  notifications: 'No notifications.',
};

export const inView = (item: NotificationItem, view: NotificationView) =>
  view === 'any' ||
  (view === 'unread' ? item.isUnread : item.isAnnouncement === (view === 'announcements'));

export const categoryOf = (item: NotificationItem) =>
  item.isAnnouncement ? 'Announcement' : item.moduleLabel || 'Notification';

/** What it is about, under the title. An announcement's title says enough. */
export const detailOf = (item: NotificationItem) => (item.isAnnouncement ? '' : item.description.trim());

/** "02 Dec 2026, 02:43 PM" as the feed sends it, shown as "02 Dec 2026". */
export const receivedDate = (item: NotificationItem) => item.timeAgo.split(', ')[0];

/** The same moment as "02 Dec 2026, 2:43 pm", the way announcements show theirs. */
export const receivedMoment = (item: NotificationItem) =>
  item.timeAgo.replace(/0?(\d{1,2}:\d{2}) ([AP]M)$/, (_, time: string, half: string) => `${time} ${half.toLowerCase()}`);

export function filterNotifications(items: NotificationItem[], view: NotificationView, search: string): NotificationItem[] {
  const term = search.trim().toLowerCase();
  return items.filter((item) =>
    inView(item, view) &&
    (!term || [item.title, item.description, item.detailedMessage ?? '', item.service, categoryOf(item)]
      .some((text) => text.toLowerCase().includes(term))),
  );
}
