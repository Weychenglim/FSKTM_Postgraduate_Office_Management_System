import React from 'react';
import { Pencil, Send } from 'lucide-react';
import type { AnnouncementItem } from '../types';
import { STATUS_LOOK, announcementName, announcementPeriod, audienceLine } from '../utils/announcementList';
import { AnnouncementLetter } from './AnnouncementLetter';
import { OverflowMenu } from './DocumentParts';
import { PortalButton, StatusBadge } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { ErrorState, LoadingState } from './StateViews';

const BACK = 'Back to Announcements';

export const AnnouncementLoading: React.FC<{ error: string | null; onRetry: () => void; onBack: () => void }> = ({ error, onRetry, onBack }) => (
  <RecordPage title="Announcement" headerClassName="[&_h1]:sr-only" backLabel={BACK} onBack={onBack}>
    {error ? <ErrorState message={error} onRetry={onRetry} /> : <LoadingState message="Loading the announcement…" />}
  </RecordPage>
);

export const AnnouncementPage: React.FC<{
  item: AnnouncementItem;
  onBack: () => void;
  onEdit: () => void;
  onPublish: () => void;
  onRemove: () => void;
  onDownload: () => Promise<void>;
}> = ({ item, onBack, onEdit, onPublish, onRemove, onDownload }) => {
  const look = STATUS_LOOK[item.status];

  return (
    <RecordPage
      title={announcementName(item)}
      headerClassName="[&_h1]:text-balance"
      backLabel={BACK}
      onBack={onBack}
      actions={item.canManage === false ? undefined : (
        <div className="flex items-center gap-2">
          {(item.status === 'Draft' || item.status === 'Scheduled') && <PortalButton icon={Pencil} onClick={onEdit}>Edit</PortalButton>}
          {item.status === 'Draft' && <PortalButton variant="primary" icon={Send} onClick={onPublish}>Publish</PortalButton>}
          <OverflowMenu label="More actions" actions={[{ label: 'Remove', danger: true, onSelect: onRemove }]} />
        </div>
      )}
    >
      <AnnouncementLetter
        sender={item.createdBy || 'Postgraduate Office'}
        line={`To: ${audienceLine(item)}`}
        aside={(
          <>
            <div className="flex gap-2">
              {item.priority === 'Urgent' && <StatusBadge tone="danger">Urgent</StatusBadge>}
              <StatusBadge tone={look.tone}>{look.label}</StatusBadge>
            </div>
            <p className="text-[13px] font-medium text-slate-500">{announcementPeriod(item)}</p>
          </>
        )}
        message={(item.content || item.summary || '').trim()}
        attachmentName={item.attachmentName}
        onDownload={onDownload}
      />
    </RecordPage>
  );
};
