import React from 'react';
import type { MarksDossierSection } from '../types';
import { formatProgressStatus } from '../utils/studentProgress';
import { EmptyState } from './StateViews';
import { StatusBadge } from './PortalPrimitives';
import { RecordAction, dateText, statusTone } from './StudentProgressParts';

/** Staff view of a student's evaluations: period, status, evaluator and deadline. */
export function StudentMarksTab({ marks, office, onNavigate }: {
  marks: MarksDossierSection;
  office: boolean;
  onNavigate: (route: string) => void;
}) {
  return (
    <section aria-labelledby="record-marks-heading" className="space-y-4">
      <h2 id="record-marks-heading" className="section-label">Marks</h2>
      {marks.tasks.length === 0 ? (
        <EmptyState title="No evaluations yet" />
      ) : (
        <div className="portal-table overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-3xs">
          <table className="data-table">
            <thead>
              <tr className="data-thead">
                <th className="data-th text-left">Period</th>
                <th className="data-th text-left">Status</th>
                <th className="data-th hidden text-left md:table-cell">Evaluator</th>
                <th className="data-th hidden text-left md:table-cell">Deadline</th>
                <th className="data-th text-right"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              {marks.tasks.map((task, index) => (
                <tr key={task.taskId ?? `${task.period}-${index}`} className="data-row">
                  <td className="data-td-strong">
                    <span className="table-primary">{task.period}</span>
                    <span className="table-note">{task.semester}</span>
                    <span className="table-note md:hidden">{task.evaluator} · {formatProgressStatus(task.evaluatorRole)} · Due {dateText(task.dueAt)}</span>
                  </td>
                  <td className="data-td">
                    <StatusBadge tone={task.status === 'RETIRED' ? 'neutral' : statusTone(task.status)}>
                      {formatProgressStatus(task.status)}
                    </StatusBadge>
                    {task.taskLifecycleStatus === 'RETIRED' && task.status !== 'RETIRED' && (
                      <span className="table-note">Assignment ended</span>
                    )}
                    {task.retirementReason && (
                      <span className="card-caption block mt-1 text-slate-400">{task.retirementReason}</span>
                    )}
                  </td>
                  <td className="data-td hidden md:table-cell">{task.evaluator}<span className="card-caption block text-slate-400">{formatProgressStatus(task.evaluatorRole)}</span></td>
                  <td className="data-td hidden md:table-cell">{dateText(task.dueAt)}<span className="card-caption block text-slate-400">{formatProgressStatus(task.deadlineState)}</span></td>
                  <td className="data-td text-right">
                    {task.taskId && (task.canOpenRecord ?? (office || task.taskLifecycleStatus === 'ACTIVE')) && <RecordAction target={task} office={office} onNavigate={onNavigate} label="Open mark record" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
