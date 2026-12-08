import React from 'react';
import { ArrowUpRight, History } from 'lucide-react';
import type { SupervisorWorkflowEvent } from '../types';
import { formatProgressStatus, resolveStudentProgressRecordRoute } from '../utils/studentProgress';
import { PortalButton, getStatusBadgeTone } from './PortalPrimitives';

export const dateText = (value: string | null | undefined): string =>
  value
    ? new Date(value).toLocaleDateString('en-MY', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : 'Not recorded';

export const statusTone = (status: string | null | undefined) => {
  const normalized = formatProgressStatus(status);
  if (normalized.includes('Rejected') || normalized.includes('Cancelled') || normalized === 'Overdue') {
    return 'danger' as const;
  }
  if (normalized.includes('Pending') || normalized.includes('Processing') || normalized === 'Draft') {
    return 'warning' as const;
  }
  if (normalized.includes('Approved') || normalized.includes('Submitted') || normalized === 'Active') {
    return 'success' as const;
  }
  return getStatusBadgeTone(normalized);
};

export function RecordDisclosure({ office, current, title, children }: { office: boolean; current: boolean; title: string; children: React.ReactNode }) {
  return office && !current ? <details className="rounded-lg border border-slate-200 bg-white p-4"><summary className="card-value cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-blue-600">{title}</summary><div className="mt-4">{children}</div></details> : <>{children}</>;
}

export const AuditTrail: React.FC<{ events?: SupervisorWorkflowEvent[]; collapsible?: boolean; label?: string }> = ({ events = [], collapsible = false, label = 'Workflow audit' }) => {
  if (events.length === 0) return null;
  const content = (
    <div className="mt-4 border-t border-slate-100 pt-4">
      <p className="section-label mb-3 flex items-center gap-2 uppercase text-slate-500">
        <History className="h-3.5 w-3.5" />
        {label}
      </p>
      <div className="space-y-3 border-l-2 border-slate-200 pl-4">
        {events.map((event) => (
          <div key={event.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="card-value text-brand-navy">
                {formatProgressStatus(event.action)}
              </p>
              <time className="card-caption text-slate-400">
                {dateText(event.createdAt)}
              </time>
            </div>
            <p className="card-description mt-1">
              {event.actorName} · {event.actorRole}
            </p>
            {event.reason && (
              <p className="card-description mt-1">{event.reason}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
  return collapsible ? <details className="mt-4 rounded-lg border border-slate-200 p-4"><summary className="card-value cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-blue-600">{label} · {events.length} {events.length === 1 ? 'event' : 'events'}</summary>{content}</details> : content;
};

export const RecordAction: React.FC<{
  target: Parameters<typeof resolveStudentProgressRecordRoute>[0];
  onNavigate: (route: string) => void;
  label?: string;
  office?: boolean;
}> = ({ target, onNavigate, label = 'Open record', office }) => (
  <PortalButton
    size="sm"
    variant="ghost"
    icon={ArrowUpRight}
    onClick={() => onNavigate(resolveStudentProgressRecordRoute(target, office))}
  >
    {label}
  </PortalButton>
);
