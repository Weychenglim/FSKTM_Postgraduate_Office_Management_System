/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import type { NotificationItem } from '../types';
import { APP_ROUTES } from '../constants/routes';
import { useNotifications } from '../context/NotificationsContext';
import { ApiError, downloadAnnouncementAttachment } from '../services';
import { notificationRoute } from '../utils/notificationLinks';
import { DecisionFeedbackProvider, useDecisionFeedback } from './DecisionFeedback';
import { NotificationList } from './NotificationList';
import { NotificationLoading, NotificationPage } from './NotificationPage';

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const NotificationsContent: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { items, loading, error, reload, markRead, markAllRead } = useNotifications();
  const publish = useDecisionFeedback()!;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const openId = matchPath(`${APP_ROUTES.notifications}/:notificationId`, pathname)?.params.notificationId ?? null;

  // Keep the open one on screen if its sender removes it while it is being read.
  const lastOpen = useRef<NotificationItem | null>(null);
  const found = openId ? items.find((item) => item.id === openId) ?? null : null;
  if (found) lastOpen.current = found;
  const openItem = found ?? (openId && lastOpen.current?.id === openId ? lastOpen.current : null);
  const missing = Boolean(openId) && !openItem && !loading && !error;
  const backToList = () => navigate(APP_ROUTES.notifications);

  useEffect(() => {
    if (!missing) return;
    publish('This notification is no longer available.', 'danger');
    navigate(APP_ROUTES.notifications, { replace: true });
  }, [missing, navigate, publish]);

  const markedId = useRef<string | null>(null);
  useEffect(() => {
    if (!openId) markedId.current = null;
    if (!found || markedId.current === found.id) return;
    markedId.current = found.id;
    if (found.isUnread) void markRead(found.id).catch(() => undefined);
  }, [openId, found, markRead]);

  const open = (item: NotificationItem) => {
    if (item.isUnread) void markRead(item.id).catch(() => undefined);
    navigate(notificationRoute(item));
  };

  const toggleRead = (item: NotificationItem) => {
    markRead(item.id, item.isUnread)
      .then(() => publish(item.isUnread ? 'Notification marked as read.' : 'Notification marked as unread.', 'success'))
      .catch((err) => publish(errorText(err, 'Failed to update notifications.'), 'danger'));
  };

  const readAll = () => {
    markAllRead()
      .then(() => publish('All notifications are marked as read.', 'success'))
      .catch((err) => publish(errorText(err, 'Failed to update notifications.'), 'danger'));
  };

  const download = async (item: NotificationItem) => {
    if (!item.announcementId || !item.attachmentName) return;
    try {
      await downloadAnnouncementAttachment(item.announcementId, item.attachmentName);
      publish(`Downloading ${item.attachmentName}.`, 'success');
    } catch (err) {
      const gone = err instanceof ApiError && err.status === 404;
      publish(gone ? 'This announcement is no longer available.' : errorText(err, 'Could not prepare the attachment.'), 'danger');
    }
  };

  return (
    <div id="notifications-announcements-root" className="pb-12 text-left font-sans">
      {openItem ? (
        <NotificationPage key={openItem.id} item={openItem} onBack={backToList} onDownload={() => download(openItem)} />
      ) : openId ? (
        <NotificationLoading error={error} onRetry={reload} onBack={backToList} />
      ) : (
        <NotificationList
          items={items}
          loading={loading}
          error={error}
          onBack={onBack}
          onRetry={reload}
          onOpen={open}
          onToggleRead={toggleRead}
          onMarkAllRead={readAll}
        />
      )}
    </div>
  );
};

export const NotificationsAnnouncements: React.FC<{ onBack: () => void }> = (props) => (
  <DecisionFeedbackProvider scopeKey="notifications"><NotificationsContent {...props} /></DecisionFeedbackProvider>
);
