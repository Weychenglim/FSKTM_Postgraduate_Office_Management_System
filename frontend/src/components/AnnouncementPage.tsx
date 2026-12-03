import React, { useState } from 'react';
import { Download, Pencil, Send } from 'lucide-react';
import type { AnnouncementItem } from '../types';
import { STATUS_LOOK, announcementName, announcementPeriod, attachmentKind, audienceLine } from '../utils/announcementList';
import { initials } from '../utils/staffAccounts';
import { KindBadge, OverflowMenu } from './DocumentParts';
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
  const [downloading, setDownloading] = useState(false);
  const look = STATUS_LOOK[item.status];
  const sender = item.createdBy || 'Postgraduate Office';
  const message = (item.content || item.summary || '').trim();

  const download = async () => {
    setDownloading(true);
    await onDownload();
    setDownloading(false);
  };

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
      <article className="app-card overflow-hidden shadow-3xs">
        <header className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:p-6">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 select-none items-center justify-center rounded-xl bg-indigo-50 text-[13px] font-extrabold text-indigo-700">{initials(sender)}</span>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-[14px] font-bold text-slate-800">{sender}</p>
              <p className="mt-0.5 text-[13px] font-medium text-slate-500">To: {audienceLine(item)}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 sm:flex-col sm:items-end">
            <div className="flex gap-2">
              {item.priority === 'Urgent' && <StatusBadge tone="danger">Urgent</StatusBadge>}
              <StatusBadge tone={look.tone}>{look.label}</StatusBadge>
            </div>
            <p className="text-[13px] font-medium text-slate-500">{announcementPeriod(item)}</p>
          </div>
        </header>
        <div className="p-5 sm:p-6">
          {message
            ? <p className="max-w-3xl whitespace-pre-line text-[15px] leading-7 text-slate-800 [overflow-wrap:anywhere]">{message}</p>
            : <p className="text-[15px] text-slate-500">No message</p>}
        </div>
        {item.attachmentName && (
          <section aria-label="Attachment" className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <KindBadge kind={attachmentKind(item.attachmentName)} />
              <span className="min-w-0 text-[14px] font-semibold text-slate-800 [overflow-wrap:anywhere]">{item.attachmentName}</span>
            </div>
            <PortalButton icon={Download} isLoading={downloading} className="w-full shrink-0 sm:w-auto" onClick={() => void download()}>Download</PortalButton>
          </section>
        )}
      </article>
    </RecordPage>
  );
};
