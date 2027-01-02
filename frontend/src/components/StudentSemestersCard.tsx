/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useState } from 'react';
import type { SemesterOutcome, SemesterTerm, StudentSemesterRow, StudentSemesters } from '../services/registrySemestersApi';
import {
  addStudentSemester,
  changeStudentSemester,
  getStudentSemesters,
  removeStudentSemester,
  saveStudentExtension,
} from '../services/registrySemestersApi';
import {
  displaySemester,
  intakeNotice,
  type SemesterNotice,
  maximumNotice,
  OUTCOME_OPTIONS,
  OUTCOME_TONE,
  semesterCount,
  TERM_OPTIONS,
  validSession,
} from '../utils/registrySemesters';
import { AlertMessage } from './AlertMessage';
import { DialogShell } from './DocumentDialogs';
import { PortalButton, PortalConfirmModal, StatusBadge } from './PortalPrimitives';
import { SelectMenu } from './SelectMenu';
import { ErrorState } from './StateViews';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

type Dialog = { kind: 'list' } | { kind: 'add' } | { kind: 'change'; row: StudentSemesterRow } | { kind: 'extension' } | null;

/** How far along a student is. Every semester opens in a pop-up, where the office corrects one; the record's current semester follows. */
export const StudentSemestersCard: React.FC<{ matric: string; readOnly: boolean; onChanged: () => void }> = ({ matric, readOnly, onChanged }) => {
  const titleId = useId();
  const [progress, setProgress] = useState<StudentSemesters | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [removing, setRemoving] = useState<StudentSemesterRow | null>(null);
  const [session, setSession] = useState('');
  const [term, setTerm] = useState<SemesterTerm>('SEMESTER_I');
  const [outcome, setOutcome] = useState<SemesterOutcome>('STUDIED');
  const [extension, setExtension] = useState('0');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setProgress(null);
    setLoadError(null);
    getStudentSemesters(matric)
      .then(found => { if (!cancelled) setProgress(found); })
      .catch(err => { if (!cancelled) setLoadError(errorText(err, 'Could not load the semesters.')); });
    return () => { cancelled = true; };
  }, [matric, attempt]);

  const open = (next: Dialog) => {
    setProblem(null);
    setSaved(null);
    if (next?.kind === 'add') {
      setSession('');
      setTerm('SEMESTER_I');
      setOutcome('STUDIED');
    }
    if (next?.kind === 'change') setOutcome(next.row.outcome);
    if (next?.kind === 'extension') {
      setExtension(String(progress?.extensionSemesters ?? 0));
      setReason(progress?.extensionReason ?? '');
    }
    setDialog(next);
  };

  const run = async (action: () => Promise<StudentSemesters>, done: string) => {
    setBusy(true);
    setProblem(null);
    setSaved(null);
    try {
      setProgress(await action());
      setDialog({ kind: 'list' });
      setSaved(done);
      onChanged();
    } catch (err) {
      setProblem(errorText(err, 'Could not save this.'));
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const save = () => {
    if (dialog?.kind === 'add') {
      if (!validSession(session)) {
        setProblem('Enter the session in the format 2026/2027.');
        return;
      }
      void run(() => addStudentSemester(matric, { session: session.trim(), term, outcome }), 'Semester added.');
    }
    if (dialog?.kind === 'change') {
      const { row } = dialog;
      void run(() => changeStudentSemester(matric, row.id, { outcome }), `${displaySemester(row.label)} updated.`);
    }
    if (dialog?.kind === 'extension') {
      const semesters = Number(extension);
      if (semesters > 0 && !reason.trim()) {
        setProblem('Enter the reason for the extension.');
        return;
      }
      void run(() => saveStudentExtension(matric, { semesters, reason: reason.trim() }), semesters > 0 ? 'Semester extension saved.' : 'Semester extension removed.');
    }
  };

  if (loadError) return <ErrorState message={loadError} onRetry={() => setAttempt(value => value + 1)} />;
  if (!progress) return <p className="app-card p-5 text-[13px] font-semibold text-slate-500">Loading the semesters...</p>;

  const warnings: SemesterNotice[] = (progress.warnings ?? []).map(warning => ({ tone: warning.level === 'stop' ? 'rose' : 'amber', text: warning.text }));
  const notices = [maximumNotice(progress), intakeNotice(progress), ...warnings].filter(Boolean) as SemesterNotice[];
  return (
    <section aria-label="Semesters" className="app-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="section-label">Semesters</h2>
        <button type="button" className="text-[13px] font-bold text-blue-700 hover:text-blue-900" onClick={() => open({ kind: 'list' })}>View all semesters</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
          <p className="card-label">Studied</p>
          <p className="mt-0.5 text-[15px] font-extrabold text-brand-navy">{semesterCount(progress.studied)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
          <p className="card-label">Minimum</p>
          {progress.hasRule ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-brand-navy">
              {progress.minimum}
              {progress.shortOfMinimum === 0
                ? <StatusBadge tone="success">Reached</StatusBadge>
                : <StatusBadge tone="neutral">{progress.shortOfMinimum} to go</StatusBadge>}
            </p>
          ) : <p className="mt-0.5 text-[13px] font-semibold text-slate-500">No rule for this programme</p>}
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
          <p className="card-label">Maximum</p>
          <p className="mt-0.5 text-[13.5px] font-extrabold text-brand-navy">{displaySemester(progress.maximumSemester) || '-'}</p>
          {progress.extensionSemesters > 0 && (
            <p className="mt-0.5 text-[11.5px] font-medium text-slate-500" title={progress.extensionReason}>
              Includes an extension of {semesterCount(progress.extensionSemesters)}
            </p>
          )}
        </div>
      </div>
      {notices.map(notice => (
        <p key={notice.text} role="status" className={`rounded-lg border px-3 py-2 text-[12px] font-semibold ${notice.tone === 'rose' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
          {notice.text}
        </p>
      ))}

      <DialogShell
        title={dialog?.kind === 'list' ? 'Semesters' : dialog?.kind === 'add' ? 'Add semester' : dialog?.kind === 'change' ? displaySemester(dialog.row.label) : 'Semester extension'}
        titleId={titleId}
        isOpen={dialog !== null}
        busy={busy}
        onClose={() => setDialog(null)}
        footer={dialog?.kind === 'list' ? (
          <div className="flex w-full flex-wrap justify-end gap-3">
            {!readOnly && progress.hasRule && (
              <button type="button" className="w-full py-2 text-left sm:mr-auto sm:w-auto text-blue-700 hover:text-blue-900 text-[12px] font-extrabold uppercase tracking-wider" onClick={() => open({ kind: 'extension' })}>
                {progress.extensionSemesters ? 'Change extension' : 'Add extension'}
              </button>
            )}
            <PortalButton onClick={() => setDialog(null)}>Close</PortalButton>
            {!readOnly && !progress.graduated && <PortalButton variant="primary" onClick={() => open({ kind: 'add' })}>Add semester</PortalButton>}
          </div>
        ) : <>
          {dialog?.kind === 'change' && (
            <PortalButton variant="danger" className="mr-auto" disabled={busy} onClick={() => setRemoving(dialog.row)}>
              Remove
            </PortalButton>
          )}
          <PortalButton onClick={() => open({ kind: 'list' })} disabled={busy}>Cancel</PortalButton>
          <PortalButton variant="primary" isLoading={busy} onClick={save}>Save</PortalButton>
        </>}
      >
        {dialog?.kind === 'list' && saved && <AlertMessage type="success" message={saved} onClose={() => setSaved(null)} />}
        {dialog?.kind === 'list' && (progress.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-[12.5px] font-semibold text-slate-600">
            No semesters on record.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {progress.rows.map(row => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3">
                <span className="text-[13px] font-semibold text-slate-800">{displaySemester(row.label)}</span>
                <span className="flex items-center gap-3">
                  <StatusBadge tone={OUTCOME_TONE[row.outcome]}>{row.outcomeLabel}</StatusBadge>
                  {!readOnly && !progress.graduated && (
                    <button type="button" className="text-blue-700 hover:text-blue-900 text-[11px] font-extrabold uppercase tracking-wider" aria-label={`Change ${row.label}`} onClick={() => open({ kind: 'change', row })}>
                      Change
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ))}
        {dialog?.kind === 'add' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 form-label mb-0">
              Session
              <input className="form-control form-control-md" value={session} disabled={busy} maxLength={9} placeholder="2026/2027" onChange={event => setSession(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 form-label mb-0">
              Semester
              <SelectMenu<SemesterTerm> value={term} options={TERM_OPTIONS} onChange={setTerm} disabled={busy} aria-label="Semester" />
            </label>
          </div>
        )}
        {(dialog?.kind === 'add' || dialog?.kind === 'change') && (
          <label className="flex flex-col gap-1.5 form-label mb-0">
            Semester status
            <SelectMenu<SemesterOutcome> value={outcome} options={OUTCOME_OPTIONS} onChange={setOutcome} disabled={busy} aria-label="Semester status" />
          </label>
        )}
        {dialog?.kind === 'extension' && (
          <>
            <label className="flex flex-col gap-1.5 form-label mb-0">
              Number of semesters
              <input className="form-control form-control-md" type="number" min={0} max={3} value={extension} disabled={busy} onChange={event => setExtension(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5 form-label mb-0">
              Reason
              <input className="form-control form-control-md" value={reason} disabled={busy} maxLength={255} onChange={event => setReason(event.target.value)} />
            </label>
          </>
        )}
        {problem && <p role="alert" className="text-[13px] font-semibold text-rose-700">{problem}</p>}
      </DialogShell>
      <PortalConfirmModal
        isOpen={removing !== null}
        title="Remove this semester?"
        message={removing ? `${displaySemester(removing.label)} will be removed from this student's record.` : ''}
        confirmLabel="Remove"
        tone="danger"
        isLoading={busy}
        onConfirm={() => { if (removing) void run(() => removeStudentSemester(matric, removing.id), `${displaySemester(removing.label)} removed.`); }}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
};
