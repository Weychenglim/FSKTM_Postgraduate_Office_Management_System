import React from 'react';
import type { NotificationItem } from '../types';
import { receivedMoment } from '../utils/notificationList';
import { AnnouncementLetter } from './AnnouncementLetter';
import { StatusBadge } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { ErrorState, LoadingState } from './StateViews';

const BACK = 'Back to Notifications';

export const NotificationLoading: React.FC<{ error: string | null; onRetry: () => void; onBack: () => void }> = ({ error, onRetry, onBack }) => (
  <RecordPage title="Notification" headerClassName="[&_h1]:sr-only" backLabel={BACK} onBack={onBack}>
    {error ? <ErrorState message={error} onRetry={onRetry} /> : <LoadingState message="Loading the notification…" />}
  </RecordPage>
);

export const NotificationPage: React.FC<{
  item: NotificationItem;
  onBack: () => void;
  onDownload: () => Promise<void>;
}> = ({ item, onBack, onDownload }) => (
  <RecordPage title={item.title} headerClassName="[&_h1]:text-balance" backLabel={BACK} onBack={onBack}>
    <AnnouncementLetter
      sender={item.service || 'Postgraduate Office'}
      line={receivedMoment(item)}
      aside={item.priority === 'high' ? <StatusBadge tone="danger">Urgent</StatusBadge> : undefined}
      message={(item.detailedMessage || item.description).trim()}
      attachmentName={item.announcementId ? item.attachmentName : null}
      onDownload={onDownload}
    />
  </RecordPage>
);
