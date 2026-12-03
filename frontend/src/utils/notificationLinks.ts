/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Where a notification leads, shared by the bell dropdown and the
// Notifications page so both open the same record.

import { NotificationItem } from '../types';
import { APP_ROUTES, routeForNotification, routeForNotificationTarget } from '../constants/routes';

/** How many notifications the bell dropdown shows. */
export const BELL_PREVIEW_COUNT = 5;

/** The newest notifications for the bell. The feed arrives newest first. */
export function latestNotifications(items: NotificationItem[], count = BELL_PREVIEW_COUNT): NotificationItem[] {
  return items.slice(0, count);
}

/**
 * The page of the record a workflow notification is about, or null for an
 * announcement or a note with no record, which is read on its own page.
 */
export function notificationRecordRoute(notification: NotificationItem): string | null {
  if (notification.isAnnouncement || !notification.targetModule || !notification.recordId) return null;
  const route = routeForNotificationTarget(notification);
  return route === APP_ROUTES.notifications ? null : route;
}

/** Where opening a notification goes: its record, or its own page. */
export const notificationRoute = (notification: NotificationItem): string =>
  notificationRecordRoute(notification) ?? routeForNotification(notification.id);
