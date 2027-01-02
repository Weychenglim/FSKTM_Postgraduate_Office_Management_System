import {DecisionFeedbackProvider, useDecisionFeedback} from './DecisionFeedback';
import {DraftNavigationGuard} from './DraftNavigationGuard';
import {useDraftDiscard} from './useDraftDiscard';
import { PortalSelect } from './PortalSelect';
import { useReturnToFocusReload } from '../utils/returnToFocus';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CoordinatorDelegation, CoordinatorDelegationInput, CoordinatorDelegationOptions } from '../types/coordinatorDelegation';
import { createCoordinatorDelegation, getCoordinatorDelegationOptions, getCoordinatorDelegations, revokeCoordinatorDelegation } from '../services/coordinatorDelegationsApi';
import { ApiError } from '../services/apiClient';
import { malaysiaToday, validateDelegation } from '../utils/coordinatorDelegations';
import { soonOrUndefined } from '../utils/decisionSubmission';
import { PortalButton, StatusBadge } from './PortalPrimitives';
import { DateField } from './DateFields';
import { ErrorState, LoadingState } from './StateViews';
import { ProgrammeCoordinators } from './ProgrammeCoordinators';

export function CoordinatorDelegationCard({ grant, office, onRevoke }: { grant: CoordinatorDelegation; office: boolean; onRevoke: (grant: CoordinatorDelegation) => void }) {
  return <article className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="section-label">{grant.programme} · {grant.coordinator.name}</h4><StatusBadge tone={grant.status === 'ACTIVE' ? 'success' : grant.status === 'REVOKED' ? 'danger' : 'neutral'}>{grant.status}</StatusBadge></div>
    <p className="card-description">{grant.startsOn} to {grant.endsOn} (inclusive, Malaysia time)</p>
    <p className="card-description whitespace-pre-wrap">{grant.justification}</p>
    <p className="card-description text-slate-500">Granted by {grant.grantedBy.name} · {new Date(grant.createdAt).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}</p>
    {grant.revokedAt && <p className="card-description text-rose-700 whitespace-pre-wrap">Revoked by {grant.revokedBy?.name ?? 'Office'} · {new Date(grant.revokedAt).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}: {grant.revocationReason}</p>}
    {office && grant.canRevoke && <PortalButton variant="danger" onClick={() => onRevoke(grant)}>Revoke</PortalButton>}
  </article>;
}

/** Read-only dashboard context; Office keeps the full delegation management view. */
export function CoordinatorProgrammeSummary({ regularProgramme, effectiveProgrammes, rows, loading = false, error, onRetry }: {
  regularProgramme: string; effectiveProgrammes: string[]; rows: CoordinatorDelegation[];
  loading?: boolean; error?: string | null; onRetry?: () => void;
}) {
  const cover = rows.filter(row => row.status === 'ACTIVE' || row.status === 'SCHEDULED');
  const history = rows.filter(row => row.status === 'EXPIRED' || row.status === 'REVOKED');
  const additionalAccess = effectiveProgrammes.filter(programme => programme !== regularProgramme && !cover.some(row => row.programme === programme));
  return <section aria-label="Your programme" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="section-label">Your programme</h2>
    <p className="mt-2 text-sm font-normal leading-6 text-slate-800 [overflow-wrap:anywhere]">{regularProgramme || 'No regular programme assigned.'}</p>
    {additionalAccess.length > 0 && <div className="mt-4 border-t border-slate-100 pt-4"><h3 className="section-label">Additional programme access</h3><ul className="mt-2 space-y-2 text-sm leading-6 text-slate-700 [overflow-wrap:anywhere]">{additionalAccess.map(programme => <li key={programme}>{programme}</li>)}</ul></div>}
    {loading && <p role="status" className="mt-3 card-description">Checking temporary programme cover…</p>}
    {error && <div className="mt-4"><ErrorState message={error} onRetry={onRetry} /></div>}
    {!loading && !error && cover.length > 0 && <div className="mt-4 border-t border-slate-100 pt-4">
      <h3 className="section-label">Temporary programme cover</h3>
      <ul className="mt-3 space-y-4">{cover.map(grant => <li key={grant.id} className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-normal leading-6 text-slate-800 [overflow-wrap:anywhere]">{grant.programme}</p><StatusBadge tone={grant.status === 'ACTIVE' ? 'success' : 'neutral'}>{grant.status === 'ACTIVE' ? 'Active' : 'Scheduled'}</StatusBadge></div>
        <p className="mt-1 card-description">{grant.startsOn} to {grant.endsOn} (Malaysia)</p>
      </li>)}</ul>
    </div>}
    {!loading && !error && history.length > 0 && <details className="mt-4 border-t border-slate-100 pt-4">
      <summary className="cursor-pointer rounded-sm text-xs font-semibold leading-6 text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600">Access history ({history.length})</summary>
      <div className="mt-3 space-y-3">{history.map(grant => <CoordinatorDelegationCard key={grant.id} grant={grant} office={false} onRevoke={() => {}} />)}</div>
    </details>}
  </section>;
}

const blank = (): CoordinatorDelegationInput => ({ programme: '', coordinatorId: 0, startsOn: malaysiaToday(), endsOn: '', justification: '' });
const fieldClass = 'text-xs font-bold font-sans normal-case tracking-normal mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-slate-800';
function DelegationsContent({ office = false, regularProgramme = '', effectiveProgrammes = [], onRefreshScope }: { office?: boolean; regularProgramme?: string; effectiveProgrammes?: string[]; onRefreshScope?: () => void }) {
  const [rows, setRows] = useState<CoordinatorDelegation[]>([]);
  const [options, setOptions] = useState<CoordinatorDelegationOptions>({ programmes: [], coordinators: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publish = useDecisionFeedback()!;
  const inFlight = useRef(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [baseline, setBaseline] = useState(blank);
  const [creating, setCreating] = useState(false);
  const [values, setValues] = useState(blank);
  const [revoking, setRevoking] = useState<CoordinatorDelegation | null>(null);
  const [reason, setReason] = useState('');
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError(null);
    try {
      const [grants, choices] = await Promise.all([getCoordinatorDelegations(current.signal), office ? getCoordinatorDelegationOptions(current.signal) : Promise.resolve(null)]);
      if (current.signal.aborted) return false;
      setRows(grants);
      if (choices) setOptions(choices);
      return true;
    } catch (failure) {
      if (!current.signal.aborted) setError(failure instanceof Error ? failure.message : 'Unable to load coordinator delegations.');
      return false;
    } finally { if (!current.signal.aborted) setLoading(false); }
  }, [office]);
  useEffect(() => { void load(); return () => controller.current?.abort(); }, [load]);
  useReturnToFocusReload(() => { if (onRefreshScope) onRefreshScope(); else void load(); }, !loading && !saving && !creating && !revoking);
  const dirty = office && (revoking ? !!reason.trim() : creating && JSON.stringify(values) !== JSON.stringify(baseline));
  const discard = useDraftDiscard(dirty, saving || loading);
  const cancel = () => { setCreating(false); setRevoking(null); setReason(''); const next = blank(); setValues(next); setBaseline(next); };
  const reviewLatest = async () => {if (inFlight.current) return; if (await load()) discard.request(() => {cancel(); setNeedsReview(false);});};
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current || loading || needsReview) return;
    const validation = revoking ? (!reason.trim() ? 'A revocation reason is required.' : null) : validateDelegation(values);
    if (validation) { setError(validation); return; }
    inFlight.current = true; setSaving(true); setError(null);
    try {
      if (revoking) await revokeCoordinatorDelegation(revoking.id, reason.trim());
      else await createCoordinatorDelegation({ ...values, justification: values.justification.trim() });
      cancel();
      const refreshing = load();
      const ready = await soonOrUndefined(refreshing);
      if (ready !== false) publish('Coordinator delegation saved.', 'success');
      const refreshed = ready ?? await refreshing;
      setNeedsReview(!refreshed);
      if (!refreshed) publish('Coordinator delegation saved, but the latest records could not be loaded. Review latest delegations before making more changes.', 'warning');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save the delegation.');
      if (failure instanceof ApiError && (failure.status === 409 || failure.status === 403)) setNeedsReview(true);
    } finally { inFlight.current = false; setSaving(false); }
  };
  if (!office) return <CoordinatorProgrammeSummary regularProgramme={regularProgramme} effectiveProgrammes={effectiveProgrammes} rows={rows} loading={loading} error={error} onRetry={() => void load()} />;
  return <div className="space-y-6">
  {options.programmes.length > 0 && <ProgrammeCoordinators options={options} grants={rows} />}
  <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-4 text-xs" aria-label="Acting coordinator delegations">
    <DraftNavigationGuard dirty={dirty} busy={saving}/>{discard.dialog}
    {needsReview && <PortalButton disabled={loading || saving} onClick={() => void reviewLatest()}>Review latest delegations</PortalButton>}
    <div className="flex flex-wrap justify-end gap-3"><div className="flex gap-2">{office && !creating && !revoking && <PortalButton disabled={loading || saving || needsReview} onClick={() => { const next = blank(); setValues(next); setBaseline(next); setCreating(true); setError(null); }}>Grant acting access</PortalButton>}</div></div>
    {error && <ErrorState message={error} onRetry={!saving && !creating && !revoking ? () => void load() : undefined} />}
    {office && (creating || revoking) && <form onSubmit={submit} className="space-y-3 rounded-xl bg-white p-4 border border-slate-200">
      {revoking ? <><h4 className="section-label">Revoke access to {revoking.programme} for {revoking.coordinator.name}</h4><label className="form-label block">Revocation reason<textarea required className={fieldClass} value={reason} onChange={e => setReason(e.target.value)} disabled={saving} /></label></> : <>
        <div className="grid gap-3 sm:grid-cols-2"><label className="form-label">Additional programme<PortalSelect required className={fieldClass} value={values.programme} disabled={saving} onChange={e => setValues({ ...values, programme: e.target.value, coordinatorId: 0 })}><option value="">Select programme</option>{options.programmes.map(p => <option key={p}>{p}</option>)}</PortalSelect></label>
        <label className="form-label">Active coordinator<PortalSelect required className={fieldClass} value={values.coordinatorId || ''} disabled={saving || !values.programme} onChange={e => setValues({ ...values, coordinatorId: Number(e.target.value) })}><option value="">Select coordinator</option>{options.coordinators.filter(c => c.programme !== values.programme).map(c => <option key={c.id} value={c.id}>{c.name} · {c.programme}</option>)}</PortalSelect></label>
        <label className="form-label">Start date (Malaysia)<DateField required min={malaysiaToday()} className="mt-1" value={values.startsOn} disabled={saving} onChange={value => setValues({ ...values, startsOn: value })} /></label>
        <label className="form-label">End date (inclusive)<DateField required min={values.startsOn || malaysiaToday()} className="mt-1" value={values.endsOn} disabled={saving} onChange={value => setValues({ ...values, endsOn: value })} /></label></div>
        <label className="form-label block">Justification<textarea required className={fieldClass} value={values.justification} disabled={saving} onChange={e => setValues({ ...values, justification: e.target.value })} /></label>
      </>}
      <div className="flex gap-2"><PortalButton disabled={needsReview || loading} type="submit" variant={revoking ? 'danger' : 'primary'} isLoading={saving}>{revoking ? 'Confirm revocation' : 'Create grant'}</PortalButton><PortalButton disabled={saving} onClick={() => discard.request(cancel)}>Cancel</PortalButton></div>
    </form>}
    {loading ? <LoadingState message="Loading coordinator delegations…" /> : <><h4 className="section-label">Current, scheduled and historical grants</h4>{rows.length === 0 ? <p className="card-description">No coordinator delegations recorded.</p> : rows.map(grant => <CoordinatorDelegationCard key={grant.id} grant={{ ...grant, canRevoke: grant.canRevoke && !saving && !needsReview }} office={office} onRevoke={grant => discard.request(() => { setRevoking(grant); setCreating(false); setReason(''); setError(null); })} />)}</>}
  </section>
  </div>;
}

export function CoordinatorDelegations(props: Parameters<typeof DelegationsContent>[0]) {return <DecisionFeedbackProvider scopeKey="coordinator-delegations"><DelegationsContent {...props}/></DecisionFeedbackProvider>;}
