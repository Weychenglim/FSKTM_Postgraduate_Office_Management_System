import { useLocation, useSearchParams } from 'react-router';
import { PortalSelect } from './PortalSelect';
import { DecisionDialog } from './DecisionDialog';
import { completeDecision } from '../utils/decisionSubmission';
import { useReturnToFocusReload } from '../utils/returnToFocus';
import { RecordPage } from './RecordPage';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  ClipboardList,
  Clock,
  FileSearch,
  Gauge,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

import type {
  ReconciliationAcceptance,
  ReconciliationAllowedResolution,
  ReconciliationFilters,
  ReconciliationIssue,
  ReconciliationListResponse,
  ReconciliationPreview,
} from '../types';
import {
  acceptReconciliationIssue,
  applyReconciliationIssue,
  getReconciliationIssues,
  previewReconciliationIssue,
} from '../services/workflowReconciliationApi';
import {
  reconciliationErrorMessage,
  reconciliationExplanation,
  reconciliationIdentity,
  reconciliationListSummary,
  reconciliationOwningRoute,
  reconciliationRepairDetails,
  resolutionPayload,
} from '../utils/workflowReconciliation';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { PageHeader, PortalButton, StatusBadge } from './PortalPrimitives';
import { OfficeToolSection } from './OfficeToolPrimitives';
import { APP_ROUTES, routeForStudentRecord, routeForSupervisorSupervisee } from '../constants/routes';
import { ApiError } from '../services/apiClient';
import { marksConfigurationRoute } from '../utils/periodPresentation';

import { CoordinatorDataTable } from './CoordinatorBrowsePrimitives';
import { AppointmentViewSwitch, WorkspaceFilterCard, TablePagination } from './RequestWorkspacePrimitives';
import { AppointmentSummaryCard } from './AppointmentPrimitives';
import { ReconciliationEvidence, ReconciliationAuditHistory, humanizeReconciliationLabel } from './ReconciliationEvidence';
export { humanizeReconciliationLabel } from './ReconciliationEvidence';

type IssueRef = Pick<ReconciliationIssue, 'issueId' | 'title'> & { programme?: string | null };

interface WorkflowReconciliationCentreProps {
  onBack: () => void;
  backLabel?: string;
  onNavigateToRoute: (route: string) => void;
  onOpenCapacity?: () => void;
}

const humanize = humanizeReconciliationLabel;

export { reconciliationOwningRoute } from '../utils/workflowReconciliation';

export const WorkflowReconciliationCentre: React.FC<WorkflowReconciliationCentreProps> = ({
  onBack,
  backLabel = 'Back to Office Dashboard',
  onNavigateToRoute,
  onOpenCapacity,
}) => {
  const [data, setData] = useState<ReconciliationListResponse | null>(null);
  const [filters, setFilters] = useState<ReconciliationFilters>({ page: 1, pageSize: 10 });
  const currentFilters = useRef(filters);
  currentFilters.current = filters;
  const [preview, setPreview] = useState<ReconciliationPreview | null>(null);
  const [requestedIssue, setRequestedIssue] = useState<IssueRef | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof applyReconciliationIssue>> | null>(null);
  const [cleared, setCleared] = useState(false);
  const [followUp, setFollowUp] = useState<IssueRef | null>(null);
  const [query, setQuery] = useSearchParams();
  const location = useLocation();
  const initialIssue = useRef(query.get('issue'));
  const previewVersion = useRef(0);
  const listVersion = useRef(0);
  const [repairApplied, setRepairApplied] = useState(false);
  const [acceptedApplied, setAcceptedApplied] = useState<ReconciliationAcceptance | null>(null);
  const [decisionMode, setDecisionMode] = useState<'repair' | 'accept'>('repair');
  const [selectedResolution, setSelectedResolution] = useState<ReconciliationAllowedResolution | null>(null);
  const [programme, setProgramme] = useState('');
  const [reason, setReason] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const load = useCallback(async (propagateError = false) => {
    const version = ++listVersion.current;
    let correctingPage = false;
    setLoading(true);
    setError(null);
    try {
      const issues = await getReconciliationIssues(currentFilters.current);
      if (version !== listVersion.current) return;
      const lastPage = Math.max(1, Math.ceil(issues.count / issues.pageSize));
      if (issues.page > lastPage) {
        correctingPage = true;
        setFilters(current => ({ ...current, page: lastPage }));
        return;
      }
      setData(issues);
    } catch (loadError) {
      if (version === listVersion.current) setError(reconciliationErrorMessage(loadError));
      if (propagateError) throw loadError;
    } finally {
      if (version === listVersion.current && !correctingPage) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 180);
    return () => { window.clearTimeout(timer); listVersion.current += 1; };
  }, [filters, load]);

  useReturnToFocusReload(() => void load(), !loading && !saving && !previewing && !requestedIssue && !reason.trim());
  const openIssue = async (issue: IssueRef, propagateError = false) => {
    const version = ++previewVersion.current;
    const sameIssue = requestedIssue?.issueId === issue.issueId && !repairApplied;
    setCleared(false);
    setFollowUp(null);
    if (query.get('issue') !== issue.issueId) {
      const params = new URLSearchParams(query);
      params.set('issue', issue.issueId);
      setQuery(params, { replace: true, preventScrollReset: true, state: location.state });
    }
    setResult(null);
    setRequestedIssue(issue);
    setPreviewing(true);
    setDrawerError(null);
    setConfirmed(false);
    if (!sameIssue) {
      setRepairApplied(false);
      setAcceptedApplied(null);
      setDecisionMode('repair');
      setPreview(null);
      setSelectedResolution(null);
      setReason('');
      setProgramme(issue.programme ?? '');
    }
    try {
      const response = await previewReconciliationIssue(issue.issueId);
      if (version !== previewVersion.current) return;
      setPreview(response);
      setSelectedResolution(response.allowedResolutions.length === 1 && !response.allowedResolutions[0].taskId
        ? response.allowedResolutions[0] : null);
    } catch (previewError) {
      if (version === previewVersion.current && previewError instanceof ApiError && previewError.status === 404 && !propagateError) {
        const body = previewError.body as {followUp?: IssueRef} | undefined;
        setFollowUp(body?.followUp ?? null);
        setCleared(true);
        setPreview(null);
        void load();
        return;
      }
      if (version === previewVersion.current) setDrawerError(reconciliationErrorMessage(previewError));
      if (propagateError) throw previewError;
    } finally {
      if (version === previewVersion.current) setPreviewing(false);
    }
  };

  // Browser Back from a source workspace must load fresh evidence, never a saved decision.
  useEffect(() => {
    const id = initialIssue.current;
    if (id && /^[A-Z0-9_.a-f]+$/.test(id)) {
      initialIssue.current = null;
      void openIssue({issueId: id, title: 'Rechecking issue'});
    }
  }, []);

  const closePreview = () => {
    const params = new URLSearchParams(query);
    params.delete('issue');
    setQuery(params, {replace: true, preventScrollReset: true, state: location.state});
    previewVersion.current += 1;
    setRequestedIssue(null);
    setRepairApplied(false);
    setAcceptedApplied(null);
    setPreviewing(false);
    setPreview(null);
    setSelectedResolution(null);
    setReason('');
    setConfirmed(false);
    setDrawerError(null);
  };

  // Keep the reviewed values visible until the post-save refresh settles.
  const finishDecision = () => {
    setConfirmOpen(false);
    setReason('');
    setConfirmed(false);
  };

  const applyRepair = async () => {
    if (repairApplied || !preview || !selectedResolution || !reason.trim() || !confirmed) return false;
    setSaving(true);
    try {
      return await completeDecision(async () => {
        const outcome = await applyReconciliationIssue(preview.issue.issueId, {
          expectedFingerprint: preview.issue.fingerprint, reason: reason.trim(),
          resolution: resolutionPayload(selectedResolution, programme),
        });
        setResult(outcome);
        setRepairApplied(true);
      }, () => load(true));
    } finally { setSaving(false); }
  };

  const acceptWarning = async () => {
    if (acceptedApplied || preview?.issue.acceptance || !preview?.canAccept || !reason.trim() || !confirmed) return false;
    setSaving(true);
    try {
      return await completeDecision(async () => {
        const response = await acceptReconciliationIssue(preview.issue.issueId, { expectedFingerprint: preview.issue.fingerprint, reason: reason.trim() });
        setAcceptedApplied(response.acceptance);
      }, () => load(true));
    } finally { setSaving(false); }
  };

  const updateFilters = (next: React.SetStateAction<ReconciliationFilters>) => {
    listVersion.current += 1;
    setLoading(true);
    setFilters(next);
  };
  const setFilter = (key: keyof ReconciliationFilters, value: string) => updateFilters(current => ({ ...current, [key]: value || undefined, page: 1 }));

  const pageCount = data ? Math.max(1, Math.ceil(data.count / data.pageSize)) : 1;
  const acceptance = acceptedApplied ?? preview?.issue.acceptance;
  const acceptedView = filters.reviewStatus === 'ACCEPTED';
  const canAccept = Boolean(!acceptedApplied && !preview?.issue.acceptance && !previewing && !drawerError && preview?.canAccept && reason.trim() && confirmed);
  const canApply = Boolean(
    !repairApplied && !acceptance && !previewing && !drawerError
    && preview?.issue.repairability === 'REPAIRABLE'
    && selectedResolution
    && reason.trim()
    && confirmed
    && (!selectedResolution?.requiresProgramme || programme),
  );
  const owningRoute = preview ? reconciliationOwningRoute(preview.issue) : null;
  const explanation = preview ? reconciliationExplanation(preview.issue) : null;
  const identity = preview ? reconciliationIdentity(preview.issue) : null;
  const duplicate = preview?.issue.issueType === 'MARKS_DUPLICATE_SUBMISSION';
  const gap = preview?.issue.issueType === 'MARKS_ASSIGNMENT_GAP';
  const student = preview?.issue.studentId;
  const semesterId = preview?.issue.currentState.semesterId;
  const periodId = preview?.issue.currentState.periodId;
  const stageReview = preview?.issue.issueType === 'MARKS_STAGE_REVIEW';
  const repairDetails = preview ? reconciliationRepairDetails(preview.issue, selectedResolution, programme) : [];
  const overdueRetirement = preview?.issue.currentState.closedWithUnfinishedWork === true && selectedResolution?.action === 'RETIRE_MARKS_TASK';
  const confirmingRetirement = decisionMode === 'repair' && overdueRetirement;
  const changePage = (page: number) => updateFilters(current => ({ ...current, page }));
  const filterActive = Boolean(filters.search || filters.module || filters.severity || filters.repairability || filters.programme);
  const checkedAt = !loading && !error ? data?.checkedAt : undefined;
  const rows = data?.results.map(issue => {
    const identity = reconciliationIdentity(issue);
    const summary = reconciliationListSummary(issue);
    const context = issue.studentId ? `${humanize(issue.recordType)} #${issue.recordId}` : identity.context;
    return { key: issue.issueId, cells: [
      <><p className="card-value">{summary.title}</p>{summary.fact && <p className="card-description mt-1">{summary.fact}</p>}</>,
      <><p className="card-value">{identity.name}</p>{context && <p className="card-description mt-1">{context}</p>}{issue.module === 'WORKFLOW_TRACKING' && !issue.issueType.startsWith('CAPACITY_') && <p className="card-description mt-1">{humanize(issue.module)}</p>}</>,
      <StatusBadge tone={issue.severity === 'BLOCKING' ? 'danger' : 'warning'}>{humanize(issue.severity)}</StatusBadge>,
      issue.acceptance ? <StatusBadge tone="neutral">Accepted</StatusBadge> : <p className="card-description">{issue.currentState.closedWithUnfinishedWork && issue.suggestion.action === 'RETIRE_MARKS_TASK' ? 'Grant extra time or retire task' : issue.repairability === 'REPAIRABLE' ? 'Repair available' : reconciliationOwningRoute(issue) ? reconciliationExplanation(issue).actionLabel : 'Refer for review'}</p>,
      <PortalButton size="sm" onClick={() => void openIssue(issue)} aria-label={`Review ${issue.title} for ${identity.name}`}>Review issue</PortalButton>,
    ] };
  }) ?? [];

  return (
    <div className="reconciliation-workspace space-y-6 pb-16 text-left">
      <DecisionDialog isOpen={confirmOpen} kind="confirmation" decisionKey={`${preview?.issue.issueId}:${decisionMode}`}
        tone={confirmingRetirement ? 'danger' : undefined}
        title={confirmingRetirement ? 'Retire this evaluation task?' : decisionMode === 'accept' ? 'Accept this warning as intentional?' : 'Apply this audited repair?'}
        context={confirmingRetirement && preview ? <div><p>{identity?.name} · Evaluation task #{preview.issue.recordId}</p><p className="card-description mt-1">{String(preview.issue.currentState.evaluator ?? '')}</p></div>
          : <div><p>{preview?.issue.title}</p>{decisionMode === 'accept' && <p className="card-description mt-1">{identity?.name}</p>}</div>}
        message={confirmingRetirement ? 'Retiring closes this task to submissions. Any saved draft and scores stay on record.'
          : decisionMode === 'accept' ? <><p>This records your review without correcting the underlying record. The warning returns if the evidence changes.</p></> : <><p>{selectedResolution?.label} will change this record and create permanent repair audit history.</p>
            <ReconciliationRepairSummary details={repairDetails} /><p>Reason: {reason}</p></>}
        confirmLabel={confirmingRetirement ? 'Retire this task' : decisionMode === 'accept' ? 'Accept as intentional' : 'Apply audited repair'}
        successMessage={confirmingRetirement ? 'Task retired and reason recorded.' : decisionMode === 'accept' ? 'Warning accepted and recorded in history.' : 'Repair completed and recorded in audit history.'}
        canConfirm={decisionMode === 'accept' ? canAccept : canApply} busy={saving} dirty={(decisionMode === 'accept' || confirmingRetirement) && (!!reason.trim() || confirmed)} onConfirm={decisionMode === 'accept' ? acceptWarning : applyRepair}
        onComplete={finishDecision}
        onClose={decisionMode === 'accept' || confirmingRetirement ? finishDecision : () => setConfirmOpen(false)}
        onReload={async () => { if (preview) await openIssue(preview.issue, true); }}>
        {confirmingRetirement ? <div className="space-y-4">
          <label className="form-label">Reason for retirement<textarea className="form-control form-control-md mt-2 min-h-24" placeholder="Explain why this evaluation is no longer required." value={reason} onChange={event => setReason(event.target.value)} /></label>
          <label className="card-description flex items-start gap-3"><input type="checkbox" className="mt-0.5 shrink-0" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I confirm this evaluation is no longer required.</span></label>
        </div> : decisionMode === 'accept' && <div className="space-y-5">
          <label className="form-label">Reason for acceptance<textarea className="form-control form-control-md mt-2 min-h-24" placeholder="Explain what you verified and why no correction is needed." value={reason} onChange={event => setReason(event.target.value)} /></label>
          <label className="card-description flex items-start gap-3"><input type="checkbox" className="mt-0.5 shrink-0" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I reviewed the evidence and accept this warning as an intentional exception.</span></label>
        </div>}
      </DecisionDialog>
      <PageHeader className="office-tool-heading" title="Workflow reconciliation"
        subtitle="Review records that have missing links or conflicting workflow information."
        backLabel={backLabel} onBack={onBack}
        actions={onOpenCapacity || checkedAt ? (
          <div className="flex min-w-0 flex-col items-start gap-2 md:items-end md:text-right">
            {onOpenCapacity && <PortalButton size="sm" icon={Gauge} onClick={onOpenCapacity}>Lecturer capacity</PortalButton>}
            {checkedAt && <p className="card-description">Checked <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })}</time> (Malaysia time)</p>}
          </div>
        ) : undefined} />
      {!loading && !error && data && <section aria-label="Reconciliation summary" className="space-y-3">
        <div className="grid gap-4 sm:grid-cols-3">
          <AppointmentSummaryCard stackedHeading title="Open issues" icon={ClipboardList} value={data.summary.total}
            badge={data.summary.blocking > 0 ? `${data.summary.blocking} blocking` : undefined} tone="danger" />
          <AppointmentSummaryCard stackedHeading title="Repair available" icon={Wrench} value={data.summary.repairable} />
          <AppointmentSummaryCard stackedHeading title="Needs separate review" icon={FileSearch} value={data.summary.reviewRequired} />
        </div>
        <details>
          <summary className="card-description w-fit cursor-pointer rounded font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">About these checks</summary>
          <div className="card-description mt-2 space-y-1">
            <p><strong>When</strong> — Records are checked when you open this page, return to it, change filters or review an issue.</p>
            <p><strong>Meaning</strong> — Warnings need review. Blocking issues can hold up work. Approved capacity increases are not issues.</p>
            <p><strong>Effects</strong> — Checking leaves records unchanged. Repairs and warning acceptance require a reason and confirmation. Accepted warnings reopen if the evidence changes.</p>
            <p><strong>Counts</strong> — Totals cover open issues across all modules. Filters narrow the list below.</p>
          </div>
        </details>
      </section>}
      <OfficeToolSection title={acceptedView ? 'Accepted warnings' : 'Issues to review'} icon={acceptedView ? ShieldCheck : ClipboardList} actions={<AppointmentViewSwitch
        label="Reconciliation views" currentLabel="Open issues" pastLabel="Accepted warnings" view={acceptedView ? 'past' : 'current'}
        onChange={view => updateFilters(current => ({ ...current, reviewStatus: view === 'past' ? 'ACCEPTED' : 'OPEN', page: 1 }))} />}>
        <div className="space-y-5 p-5">
          <WorkspaceFilterCard onReset={() => updateFilters({ page: 1, pageSize: filters.pageSize, reviewStatus: filters.reviewStatus })}>
            <label className="form-label sm:col-span-2 xl:col-span-4">Find an issue
              <input type="search" className="form-control form-control-md mt-1" placeholder="Issue, lecturer, staff number, student or semester"
                value={filters.search ?? ''} onChange={event => setFilter('search', event.target.value)} />
            </label>
            <label className="form-label">Module<PortalSelect className="form-control form-control-md mt-1" value={filters.module ?? ''} onChange={event => setFilter('module', event.target.value)}>
              <option value="">All modules</option><option value="DASHBOARD">Dashboard / Calendar</option>
              <option value="SUPERVISOR_APPOINTMENTS">Supervisor appointments</option><option value="PANEL_APPOINTMENTS">Panel appointments</option>
              <option value="MARKS">Marks</option><option value="WORKFLOW_TRACKING">Workflow and capacity</option>
            </PortalSelect></label>
            <label className="form-label">Severity<PortalSelect className="form-control form-control-md mt-1" value={filters.severity ?? ''} onChange={event => setFilter('severity', event.target.value)}>
              <option value="">All severities</option><option value="BLOCKING">Blocking</option><option value="WARNING">Warning</option>
            </PortalSelect></label>
            <label className="form-label">Next step<PortalSelect className="form-control form-control-md mt-1" value={filters.repairability ?? ''} onChange={event => setFilter('repairability', event.target.value)}>
              <option value="">All next steps</option><option value="REPAIRABLE">Repair available</option><option value="REVIEW_REQUIRED">Needs separate review</option>
            </PortalSelect></label>
            <label className="form-label">Programme<PortalSelect className="form-control form-control-md mt-1" value={filters.programme ?? ''} onChange={event => setFilter('programme', event.target.value)}>
              <option value="">All programmes</option>{data?.availableProgrammes.map(item => <option key={item} value={item}>{item}</option>)}
            </PortalSelect></label>
          </WorkspaceFilterCard>
          {loading ? <LoadingState message="Checking saved workflow records…" />
            : error ? <ErrorState message={error} onRetry={() => void load()} />
            : !data?.results.length ? <EmptyState announce title={filterActive ? 'No matching issues' : acceptedView ? 'No accepted warnings' : 'No issues found'} description={filterActive ? 'Try changing or clearing the filters.' : acceptedView ? 'Accepted warnings appear here while the reviewed evidence is unchanged.' : 'The current checks found no inconsistencies in the saved records.'} />
            : <>
              <p className="card-description">Showing {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.count)} of {data.count} issues</p>
              <CoordinatorDataTable label="Reconciliation issues" columns={['Issue', 'Affected record', 'Severity', 'Next step', 'Action']} rows={rows} />
              <TablePagination page={data.page} pageCount={pageCount} total={data.count} noun="issues" pageSize={data.pageSize}
                onPage={changePage} onPageSize={pageSize => updateFilters(current => ({ ...current, page: 1, pageSize }))} />
            </>}
        </div>
      </OfficeToolSection>
      {requestedIssue && <RecordPage title={preview?.issue.title ?? requestedIssue.title} backLabel="Back to Workflow Reconciliation" onBack={closePreview}
        pageKey="reconciliation-review" dirty={!!reason.trim() || confirmed} busy={saving}>
        {cleared && <OfficeToolSection title="This issue is no longer detected">
          <div className="space-y-4 p-5"><p className="card-description">Check the refreshed list for any remaining assignments or registration issues.</p>
            {followUp && <PortalButton variant="primary" onClick={() => void openIssue(followUp)}>{followUp.title}</PortalButton>}
            <PortalButton onClick={closePreview}>Return to issues</PortalButton></div>
        </OfficeToolSection>}
        {drawerError && <ErrorState compact title="Unable to validate this issue" message={drawerError} onRetry={() => void openIssue(requestedIssue)} />}
        {previewing && !preview ? <LoadingState message="Validating current issue state…" /> : preview && explanation && identity && <div className="reconciliation-review space-y-5">
          {!repairApplied && <OfficeToolSection title={identity.name} description={identity.context} actions={<StatusBadge tone={preview.issue.severity === 'BLOCKING' ? 'danger' : 'warning'} icon={AlertTriangle}>{humanize(preview.issue.severity)}</StatusBadge>}>
            <div className="space-y-6 p-5">
              <div className="space-y-2"><h3 className="section-heading">Why this was flagged</h3><p className="card-description text-slate-700">{explanation.why}</p></div>
              <div className="reconciliation-effect"><h3 className="card-value">What this affects</h3><p className="card-description mt-2">{explanation.effect}</p></div>
            </div>
          </OfficeToolSection>}
          {!repairApplied && <OfficeToolSection title={preview.issue.issueType === 'CAPACITY_LEGACY_LIMIT_DIVERGENCE' ? 'Compare the saved limits' : 'Recorded evidence'}>
            <div className="p-5"><ReconciliationEvidence issue={preview.issue} /></div>
          </OfficeToolSection>}
          {repairApplied ? <OfficeToolSection title={result?.resolved === false ? 'Saved · further review required' : overdueRetirement ? 'Task retired' : 'Repair completed'} description={`${identity.name}: the change has been saved and recorded in repair history.`} actions={<StatusBadge tone="success">Saved</StatusBadge>}>
            <div className="space-y-4 p-5">
              {result?.resolved && <p className="card-description">Rechecked. This issue is no longer detected.</p>}
              {selectedResolution?.action === 'COPY_CAPACITY_PLAN' && owningRoute &&
                <PortalButton onClick={() => onNavigateToRoute(owningRoute)}>Review and publish the draft</PortalButton>}
              {Boolean(result?.followUps?.length) && <div className="space-y-2">
                <h3 className="card-value">Related issues still open</h3>
                {result?.followUps?.map(row => <div key={row.issueId}><PortalButton disabled={saving}
                  onClick={() => void openIssue(row)}>{row.title}</PortalButton></div>)}
              </div>}
              <PortalButton onClick={closePreview}>Return to issues</PortalButton>
            </div>
          </OfficeToolSection> : acceptance ? <OfficeToolSection title="Accepted as intentional" actions={<StatusBadge tone="neutral">Accepted</StatusBadge>}>
            <div className="space-y-4 p-5">
              <p className="card-description">Reviewed by {acceptance.actor.name} on {new Date(acceptance.createdAt).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })} (Malaysia time).</p>
              <div><h3 className="card-value">Reason</h3><p className="card-description mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{acceptance.reason}</p></div>
              <p className="card-description">The underlying record was not changed. This warning returns to Open issues if the evidence changes.</p>
              <PortalButton onClick={closePreview}>Return to issues</PortalButton>
            </div>
          </OfficeToolSection> : overdueRetirement ? <OfficeToolSection title="Choose how to handle this evaluation">
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <span className="rounded-lg bg-blue-50 p-2 text-blue-700"><Clock size={18} aria-hidden="true" /></span>
                <h3 className="card-value">Allow a late submission</h3>
                <p className="card-description">Set a new deadline if the evaluator still needs to submit marks.</p>
                {owningRoute && <PortalButton className="mt-auto" icon={ArrowUpRight} disabled={saving || previewing || !!drawerError} onClick={() => onNavigateToRoute(owningRoute)}>{explanation.actionLabel}</PortalButton>}
              </div>
              <div className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <span className="rounded-lg bg-slate-200/70 p-2 text-slate-700"><Archive size={18} aria-hidden="true" /></span>
                <h3 className="card-value">Close the task</h3>
                <p className="card-description">Use this when the evaluation is no longer required. Saved marks stay on record.</p>
                <PortalButton className="mt-auto" disabled={saving || previewing || !!drawerError} onClick={() => { setDecisionMode('repair'); setConfirmOpen(true); }}>Retire this task</PortalButton>
              </div>
            </div>
          </OfficeToolSection> : <OfficeToolSection title={preview.issue.repairability === 'REPAIRABLE' ? 'Review the proposed repair' : 'Recommended next step'}>
            <div className="space-y-5 p-5">
              <p className="card-description">{explanation.next}</p>
              {preview.issue.dependencies.length > 0 && <ul className="card-description list-disc space-y-2 pl-5">{preview.issue.dependencies.map(item => <li key={item}>{item}</li>)}</ul>}
              {stageReview && preview.issue.repairability === 'REVIEW_REQUIRED' && <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <h3 className="card-value">What to share with the Programme Coordinator</h3>
                <ul className="card-description mt-2 list-disc space-y-1 pl-5">
                  <li>{preview.issue.studentId ? <>Student ID <strong>{preview.issue.studentId}</strong>, the semester and confirmed RP stage.</> : 'The student ID, semester and confirmed RP stage.'}</li>
                  <li>{owningRoute ? <>Marks record <strong>MRK-{preview.issue.recordId.padStart(5, '0')}</strong> and the task and entry status shown above.</> : 'The evaluation task reference and its recorded status.'}</li>
                </ul>
              </div>}
              <div className="flex flex-wrap gap-2.5">
                {stageReview && <PortalButton variant="primary" icon={ArrowUpRight} disabled={saving || previewing || !!drawerError}
                  onClick={() => onNavigateToRoute(APP_ROUTES.registryProjectStages)}>Open RP Registration</PortalButton>}
                {owningRoute && !duplicate && <PortalButton variant={stageReview || preview.allowedResolutions.length ? undefined : 'primary'} icon={ArrowUpRight} disabled={saving || previewing || !!drawerError} onClick={() => onNavigateToRoute(owningRoute)}>{explanation.actionLabel}</PortalButton>}
                {(gap || duplicate || stageReview) && student && owningRoute !== routeForStudentRecord(student) &&
                  <PortalButton disabled={saving || previewing} onClick={() => onNavigateToRoute(routeForStudentRecord(student))}>View student record</PortalButton>}
                {(duplicate || (gap && preview.issue.currentState.reason === 'INELIGIBLE_EVALUATOR')) && student &&
                  <PortalButton disabled={saving || previewing} onClick={() => onNavigateToRoute(routeForSupervisorSupervisee(student))}>Review supervisory team</PortalButton>}
                {gap && typeof semesterId === 'number' && typeof periodId === 'number' &&
                  <PortalButton disabled={saving || previewing} onClick={() => onNavigateToRoute(marksConfigurationRoute(semesterId, periodId))}>Review evaluation period</PortalButton>}
                <PortalButton disabled={saving || previewing || !!reason.trim() || confirmed} onClick={() => void openIssue(preview.issue)}>Recheck this issue</PortalButton>
              </div>
              {preview.issue.repairability === 'REPAIRABLE' && preview.allowedResolutions.length > 0 ? <fieldset disabled={saving || previewing || !!drawerError} className="min-w-0 space-y-5 border-t border-slate-200 pt-5">
                {duplicate ? <fieldset className="space-y-3">
                  <legend className="form-label">Choose the official result</legend>
                  {preview.allowedResolutions.map(item => <label key={item.taskId} className="card-description flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3">
                    <input type="radio" name="officialSubmission" className="mt-1 shrink-0" checked={item.taskId === selectedResolution?.taskId}
                      onChange={() => { setSelectedResolution(item); setConfirmed(false); }} />
                    <span>{item.label}</span>
                  </label>)}
                </fieldset> : <label className="form-label">Proposed change<PortalSelect className="form-control form-control-md mt-2" value={selectedResolution?.action ?? ''} onChange={event => setSelectedResolution(preview.allowedResolutions.find(item => item.action === event.target.value) ?? null)}>
                  {preview.allowedResolutions.map(item => <option key={item.action} value={item.action}>{item.label}</option>)}
                </PortalSelect></label>}
                <ReconciliationRepairSummary details={repairDetails} />
                {selectedResolution?.requiresProgramme && <label className="form-label">Managed programme<PortalSelect className="form-control form-control-md mt-2" value={programme} onChange={event => setProgramme(event.target.value)}>
                  <option value="">Select managed programme</option>{data?.availableProgrammes.map(item => <option key={item} value={item}>{item}</option>)}
                </PortalSelect></label>}
                <label className="form-label">Reason for repair<textarea className="form-control form-control-md mt-2 min-h-24" placeholder="Explain what you verified and why this repair is appropriate." value={reason} onChange={event => setReason(event.target.value)} /></label>
                <label className="card-description flex items-start gap-3"><input type="checkbox" className="mt-0.5 shrink-0" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>{duplicate || Boolean(preview.issue.currentState.submittedDecision)
                    ? 'I verified this academic decision with the Programme Coordinator and recorded the justification.'
                    : 'I confirm this individual repair after reviewing the current state and affected identifiers.'}</span></label>
                <PortalButton variant="primary" icon={Wrench} isLoading={saving} disabled={!canApply} onClick={() => { setDecisionMode('repair'); setConfirmOpen(true); }}>Review and confirm repair</PortalButton>
              </fieldset> : preview.canAccept ? <div className="flex justify-end border-t border-slate-200 pt-4">
                <PortalButton size="sm" icon={ShieldCheck} className="w-full sm:w-auto" disabled={saving || previewing || !!drawerError} onClick={() => { setDecisionMode('accept'); setConfirmOpen(true); }}>Accept as intentional</PortalButton>
              </div> : null}
            </div>
          </OfficeToolSection>}
          <ReconciliationAuditHistory key={`${preview.issue.issueId}:${repairApplied}:${acceptance?.id ?? ''}`} issue={preview.issue} />
        </div>}
      </RecordPage>}
    </div>
  );
};

function ReconciliationRepairSummary({ details }: { details: { label: string; value: string }[] }) {
  return details.length ? <dl className="my-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
    {details.map(item => <div key={item.label} className="min-w-0"><dt className="card-description">{item.label}</dt><dd className="card-value mt-1 [overflow-wrap:anywhere]">{item.value}</dd></div>)}
  </dl> : null;
}
