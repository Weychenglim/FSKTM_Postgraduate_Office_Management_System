import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { attachmentKind } from '../utils/announcementList';
import { initials } from '../utils/staffAccounts';
import { KindBadge } from './DocumentParts';
import { PortalButton } from './PortalPrimitives';

export const AnnouncementLetter: React.FC<{
  sender: string;
  line: string;
  aside?: React.ReactNode;
  message: string;
  attachmentName?: string | null;
  onDownload: () => Promise<void>;
}> = ({ sender, line, aside, message, attachmentName, onDownload }) => {
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    await onDownload();
    setDownloading(false);
  };

  return (
    <article className="app-card overflow-hidden shadow-3xs">
      <header className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 shrink-0 select-none items-center justify-center rounded-xl bg-indigo-50 text-[13px] font-extrabold text-indigo-700">{initials(sender)}</span>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="text-[14px] font-bold text-slate-800">{sender}</p>
            <p className="mt-0.5 text-[13px] font-medium text-slate-500">{line}</p>
          </div>
        </div>
        {aside && <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 sm:flex-col sm:items-end">{aside}</div>}
      </header>
      <div className="p-5 sm:p-6">
        {message
          ? <p className="max-w-3xl whitespace-pre-line text-[15px] leading-7 text-slate-800 [overflow-wrap:anywhere]">{message}</p>
          : <p className="text-[15px] text-slate-500">No message</p>}
      </div>
      {attachmentName && (
        <section aria-label="Attachment" className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <KindBadge kind={attachmentKind(attachmentName)} />
            <span className="min-w-0 text-[14px] font-semibold text-slate-800 [overflow-wrap:anywhere]">{attachmentName}</span>
          </div>
          <PortalButton icon={Download} isLoading={downloading} className="w-full shrink-0 sm:w-auto" onClick={() => void download()}>Download</PortalButton>
        </section>
      )}
    </article>
  );
};
