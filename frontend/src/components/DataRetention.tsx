/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import type { RetentionPage } from '../services/registrySemestersApi';
import { getRetention, removeRetainedData } from '../services/registrySemestersApi';
import { APP_ROUTES } from '../constants/routes';
import { studentCount } from '../utils/registrySemesters';
import { DialogShell } from './DocumentDialogs';
import { PortalButton, PortalToast, StatusBadge } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { PersonRow } from './RegistryPersonRow';
import { ErrorState, LoadingState } from './StateViews';

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const DataRetention: React.FC = () => {
  const navigate = useNavigate();
  const titleId = useId();
  const [data, setData] = useState<RetentionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'warning' } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getRetention()
      .then(found => { if (!cancelled) setData(found); })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load this page.'); });
    return () => { cancelled = true; };
  }, [reload]);

  const page = (children: React.ReactNode) => (
    <RecordPage title="Data retention" backLabel="Back to Student Registry" onBack={() => navigate(APP_ROUTES.registry)} busy={busy}>{children}</RecordPage>
  );

  if (error) return page(<ErrorState message={error} onRetry={() => setReload(value => value + 1)} />);
  if (!data) return page(<LoadingState message="Loading..." />);

  const open = () => {
    setReference('');
    setProblem(null);
    setConfirming(true);
  };

  const remove = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await removeRetainedData(reference.trim(), data.due.map(row => row.matric));
      setConfirming(false);
      setNotice(result.failed.length
        ? { tone: 'warning', message: `Data removed for ${studentCount(result.removed)}. Could not remove: ${result.failed.join(', ')}.` }
        : { tone: 'success', message: `Data removed for ${studentCount(result.removed)}.` });
      setReload(value => value + 1);
    } catch (err) {
      setProblem(err instanceof Error && err.message ? err.message : 'Could not remove the data.');
    } finally {
      setBusy(false);
    }
  };

  return page(
    <div className="space-y-5">
      {data.missing > 0 && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[14px] font-semibold text-amber-900">
          {studentCount(data.missing)} {data.missing === 1 ? 'has' : 'have'} no end date recorded and {data.missing === 1 ? 'is' : 'are'} not counted.
        </p>
      )}
      <section aria-label="Due for removal" className="app-card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-extrabold text-brand-navy">Past {data.years} years</h3>
            {data.soon > 0 && <p className="text-[13px] text-slate-500">{studentCount(data.soon)} within the next year.</p>}
          </div>
          {data.due.length > 0 && <PortalButton variant="dangerSolid" onClick={open}>Remove data</PortalButton>}
        </div>
        {data.due.length ? (
          <ul className="divide-y divide-slate-100">
            {data.due.map(row => (
              <PersonRow key={row.matric} person={row} detail={<p className="mt-0.5 text-[12.5px] text-slate-500">Ended {day(row.endedOn)}. Due {day(row.dueOn)}.</p>} action={<StatusBadge tone="neutral">{row.status}</StatusBadge>} />
            ))}
          </ul>
        ) : <p className="text-[13px] font-semibold text-slate-400">Nobody yet.</p>}
      </section>
      {data.removals.length > 0 && (
        <section aria-label="Removed" className="app-card space-y-4 p-5 sm:p-6">
          <h3 className="text-[15.5px] font-extrabold text-brand-navy">Removed</h3>
          <ul className="divide-y divide-slate-100">
            {data.removals.map(row => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-slate-800 [overflow-wrap:anywhere]">{row.reference}</p>
                  <p className="mt-0.5 text-[12.5px] text-slate-500">{day(row.on)}{row.by ? `. ${row.by}` : ''}</p>
                </div>
                <StatusBadge tone="neutral">{studentCount(row.count)}</StatusBadge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <DialogShell
        title={`Remove the data of ${studentCount(data.due.length)}?`}
        titleId={titleId}
        isOpen={confirming}
        busy={busy}
        onClose={() => setConfirming(false)}
        footer={<>
          <PortalButton disabled={busy} onClick={() => setConfirming(false)}>Cancel</PortalButton>
          <PortalButton variant="dangerSolid" isLoading={busy} disabled={!reference.trim()} onClick={() => void remove()}>Remove data</PortalButton>
        </>}
      >
        <p className="text-[13.5px] font-semibold text-rose-700">This cannot be undone.</p>
        <label className="flex flex-col gap-1.5 form-label mb-0">
          Disposal approval reference
          <input className="form-control form-control-md" maxLength={120} value={reference} disabled={busy} onChange={event => setReference(event.target.value)} />
        </label>
        {problem && <p role="alert" className="text-[13px] font-semibold text-rose-700">{problem}</p>}
      </DialogShell>
      <PortalToast message={notice?.message ?? null} tone={notice?.tone} durationMs={6000} onClose={() => setNotice(null)} />
    </div>,
  );
};
