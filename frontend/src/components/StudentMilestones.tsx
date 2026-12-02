import React from 'react';
import type { TimelineDossierSection } from '../types';
import { formatProgressStatus } from '../utils/studentProgress';
import { StatusBadge } from './PortalPrimitives';
import { dateText, statusTone } from './StudentProgressParts';

export function MilestoneStatus({ office, status }: { office: boolean; status: string }) {
  const ended = office && status === 'COMPLETED';
  return <StatusBadge tone={ended ? 'neutral' : statusTone(status)}>{ended ? 'Ended' : formatProgressStatus(status)}</StatusBadge>;
}

/** This semester's calendar milestones for the student's project stage. */
export function StudentMilestones({ timeline, office }: { timeline: TimelineDossierSection; office: boolean }) {
  return (
    <section aria-labelledby="record-milestones-heading" className="app-card space-y-3 p-5">
      <div>
        <h2 id="record-milestones-heading" className="section-label">This semester's milestones</h2>
        {timeline.semester && timeline.session && <p className="card-description mt-1">{timeline.semester} · {timeline.session}</p>}
      </div>
      {timeline.entries.length === 0 ? (
        <p className="text-[13px] text-slate-500">{timeline.semester ? 'No milestones for this student.' : 'No active timeline.'}</p>
      ) : (
        <div className="space-y-0 border-y border-slate-200">
          {timeline.entries.map((entry) => (
            <div key={entry.recordId} className="grid gap-3 border-b border-slate-100 py-4 last:border-b-0 sm:grid-cols-[90px_1fr_auto] sm:items-center">
              <MilestoneStatus office={office} status={entry.status} />
              <div>
                <p className="card-value text-brand-navy">{entry.title}</p>
                <p className="card-description mt-1">{entry.detail}</p>
              </div>
              <p className="card-description">{dateText(entry.deadlineStart)} to {dateText(entry.deadlineEnd)}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
