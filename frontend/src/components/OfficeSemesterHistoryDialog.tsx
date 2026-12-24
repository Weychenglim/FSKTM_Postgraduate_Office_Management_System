import React, {useState} from 'react';
import {Check, ChevronRight, X} from 'lucide-react';
import type {AcademicSemester} from '../types/academicSemester';
import {effectiveSemesterStatus, formatSemesterLifecycle, groupSemesterHistory} from '../utils/academicSemesters';
import {formatMalaysiaDate} from '../utils/malaysiaDateTime';
import {PortalModal, useModalTitle} from './PortalModal';
import {PortalButton, StatusBadge, getStatusBadgeTone} from './PortalPrimitives';
import {PortalSelect} from './PortalSelect';
import {EmptyState} from './StateViews';
import {WorkspacePagination, useTablePage} from './RequestWorkspacePrimitives';

export function OfficeSemesterHistoryDialog({semesters, selectedId, onClose, onSelect}: {
  semesters: AcademicSemester[];
  selectedId: number | null;
  onClose: () => void;
  onSelect: (id: number) => void;
}) {
  const titleId = useModalTitle();
  const [session, setSession] = useState('');
  const sessions = groupSemesterHistory(semesters);
  const rows = sessions.filter(([key]) => !session || key === session).flatMap(([, group]) => group);
  const page = useTablePage(rows, session);
  return <PortalModal isOpen onClose={onClose} labelledBy={titleId} className="max-w-xl p-0 overflow-hidden">
    <div className="flex max-h-[calc(90dvh-2px)] flex-col">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
        <div>
          <h2 id={titleId} className="section-heading">Past semesters</h2>
          {sessions.length > 0 && <p className="card-description mt-1">Select a previous semester to review.</p>}
        </div>
        <button type="button" className="icon-button h-9 w-9 shrink-0" aria-label="Close past semesters" onClick={onClose}><X size={16} aria-hidden="true"/></button>
      </header>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
        <div>
          <label htmlFor={`${titleId}-session`} className="form-label mb-1 block">Academic session</label>
          <PortalSelect id={`${titleId}-session`} value={session} onChange={event => setSession(event.target.value)}>
            <option value="">All academic sessions</option>
            {sessions.map(([key]) => <option key={key} value={key}>{key}</option>)}
          </PortalSelect>
        </div>
        {groupSemesterHistory(page.rows).map(([key, group]) => <section key={key} aria-labelledby={`${titleId}-${key}`}>
          <h3 id={`${titleId}-${key}`} className="card-value break-words">{key}</h3>
          <ul className="mt-1 divide-y divide-slate-200 border-y border-slate-200">
            {group.map(row => {
              const status = effectiveSemesterStatus(row);
              const selected = row.id === selectedId;
              return <li key={row.id}>
                <button type="button" aria-current={selected ? 'true' : undefined}
                  className="flex w-full items-center gap-2 rounded px-2 py-2.5 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-navy"
                  onClick={() => onSelect(row.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="card-value block break-words">{formatSemesterLifecycle(row.term)}</span>
                    <span className="card-description block">{formatMalaysiaDate(row.startsOn)} – {formatMalaysiaDate(row.endsOn)}</span>
                  </span>
                  <StatusBadge tone={getStatusBadgeTone(status)}>{formatSemesterLifecycle(status)}</StatusBadge>
                  {selected ? <Check size={16} className="shrink-0 text-brand-navy" aria-hidden="true"/> : <ChevronRight size={16} className="shrink-0 text-slate-500" aria-hidden="true"/>}
                </button>
              </li>;
            })}
          </ul>
        </section>)}
        {!page.total && <EmptyState compact announce title="No past semesters are available." />}
      </div>
      <footer className="shrink-0 space-y-2 border-t border-slate-200 px-4 py-3 sm:px-6">
        {!!page.total && <p role="status" className="card-description">Showing {(page.page - 1) * page.pageSize + 1}–{Math.min(page.page * page.pageSize, page.total)} of {page.total}</p>}
        <WorkspacePagination page={page.page} pageCount={page.pageCount} total={page.total} noun="semesters" onPage={page.onPage} showTotal={false}/>
        <div className="flex justify-end"><PortalButton onClick={onClose}>Cancel</PortalButton></div>
      </footer>
    </div>
  </PortalModal>;
}
