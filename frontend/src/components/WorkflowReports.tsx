import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInRouterContext, useSearchParams } from 'react-router';
import { Download } from 'lucide-react';
import type { UserRole, WorkflowReport, WorkflowReportFilters } from '../types';
import { downloadWorkflowReport, getWorkflowReport } from '../services';
import { buildWorkflowReportQuery } from '../utils/workflowReports';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { AlertMessage } from './AlertMessage';
import { DateField } from './DateFields';
import { DecisionFeedbackProvider, useDecisionFeedback } from './DecisionFeedback';
import { useListState } from './ListState';
import { PageHeader, PortalButton, PortalCard } from './PortalPrimitives';
import { PortalSelect } from './PortalSelect';
import { WorkspaceFilterCard } from './RequestWorkspacePrimitives';
import { ErrorState, LoadingState } from './StateViews';

const recordCountFormat = new Intl.NumberFormat('en-MY');

interface WorkflowReportsProps {
  currentUserRole: UserRole;
  onBack: () => void;
}

function useReportViewState<T>(office: boolean, field: string, initial: T) {
  const stored = useListState('OfficeWorkflowReports', field, initial);
  const local = useState(initial);
  return office ? stored : local;
}

const filterKeys = ['semester', 'programme', 'startDate', 'endDate'] as const;

const WorkflowReportsContent: React.FC<WorkflowReportsProps & { route?: ReturnType<typeof useSearchParams> }> = ({
  currentUserRole,
  onBack,
  route,
}) => {
  const office = currentUserRole === 'Office Staff/Admin';
  const [report, setReport] = useState<WorkflowReport | null>(null);
  const [savedFilters, saveFilters] = useReportViewState<WorkflowReportFilters>(office, 'filters', { semester: 'active' });
  const params = route?.[0];
  // A shared scope replaces the entire remembered selection, including omitted fields.
  const linkedFilters = useMemo(() => {
    if (!params || !filterKeys.some(key => params.has(key))) return null;
    const scope: WorkflowReportFilters = { semester: 'active' };
    for (const key of filterKeys) {
      const value = params.get(key)?.trim();
      if (value && (office || key !== 'programme')) scope[key] = value;
    }
    return scope;
  }, [params, office]);
  const filters = linkedFilters ?? savedFilters;
  useEffect(() => {
    if (linkedFilters) saveFilters(linkedFilters);
  }, [linkedFilters, saveFilters]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const validationError = filters.startDate && filters.endDate && filters.startDate > filters.endDate
    ? 'End date must be on or after start date.' : null;
  const requestGeneration = useRef(0);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const reportQuery = buildWorkflowReportQuery(filters);
  const reportPending = loading || (!validationError && !error && loadedQuery !== reportQuery);
  const [exporting, setExporting] = useState(false);
  const publish = useDecisionFeedback()!;
  const exportInFlight = useRef(false);
  const loadReport = useCallback(() => {
    const generation = ++requestGeneration.current;
    setError(null);
    if (validationError) { setLoading(false); return; }
    setLoading(true);
    getWorkflowReport(filters)
      .then(result => {
        if (generation !== requestGeneration.current) return;
        setReport(result);
        setLoadedQuery(buildWorkflowReportQuery(filters));
      })
      .catch(reason => {
        if (generation === requestGeneration.current) setError(reason instanceof Error ? reason.message : 'Unable to load export options.');
      })
      .finally(() => { if (generation === requestGeneration.current) setLoading(false); });
  }, [filters, validationError]);

  useEffect(() => {
    loadReport();
    return () => { requestGeneration.current++; };
  }, [loadReport]);

  const setFilters = (next: WorkflowReportFilters) => {
    if (!route) return saveFilters(next);
    const [search, setSearch] = route;
    const updated = new URLSearchParams(search);
    for (const key of filterKeys) updated.delete(key);
    if (next.semester === 'active' && !next.programme && !next.startDate && !next.endDate) {
      saveFilters(next);
    } else {
      new URLSearchParams(buildWorkflowReportQuery(next)).forEach((value, key) => updated.set(key, value));
    }
    setSearch(updated, { replace: true, preventScrollReset: true });
  };
  const updateFilters = (patch: Partial<WorkflowReportFilters>) => setFilters({ ...filters, ...patch });
  const resetFilters = () => setFilters({ semester: 'active' });

  const exportWorkbook = async () => {
    if (exportInFlight.current || !report || reportPending || validationError || error || exporting) return;
    exportInFlight.current = true;
    setExporting(true);
    try {
      await downloadWorkflowReport(filters);
      publish('Workflow workbook prepared. Your browser will handle the download.', 'success');
    } catch (reason) {
      publish(reason instanceof Error ? reason.message : 'Unable to prepare the workbook.', 'danger');
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  const semester = report?.filters.selectedSemester?.semester
    ?? (filters.semester === 'all' ? 'All semesters'
      : filters.semester === 'unassigned' ? 'Legacy / Unassigned'
      : filters.semester === 'active' ? 'Active semester' : filters.semester);
  const programme = office ? filters.programme || 'All authorised programmes' : report?.scope?.programme;
  const dateRange = [
    filters.startDate && `From ${formatMalaysiaDate(filters.startDate)}`,
    filters.endDate && `Through ${formatMalaysiaDate(filters.endDate)}`,
  ].filter(Boolean).join(' · ');
  const matchingReport = reportPending || validationError || error ? null : report;
  const matchingCount = matchingReport?.overview.totalRecords ?? 0;
  const matchingSheets = [
    { label: 'Supervisor appointments', total: matchingReport?.supervisor?.total ?? 0 },
    { label: 'Panel appointments', total: matchingReport?.panel?.total ?? 0 },
    { label: 'Research amendments', total: matchingReport?.researchAmendments?.total ?? 0 },
    { label: 'Marks', total: matchingReport?.marks?.total ?? 0 },
    { label: 'Timeline', total: matchingReport?.timeline?.total ?? 0 },
  ].filter(({ total }) => total > 0);

  return (
    <div id="workflow-reports-workspace" className="space-y-6 pb-16 text-left">
      <PageHeader
        title="Export workflow records"
        subtitle="Download the current status of authorised workflow records."
        backLabel="Back to Dashboard"
        onBack={onBack}
      />

      <PortalCard padding="md" role="region" aria-label="Report filters">
        <h2 className="section-label mb-4">Choose records to export</h2>
        <p className="card-description mb-3">
          Optional dates filter by request date, evaluation deadline or assignment date, or calendar start date.
        </p>
        <WorkspaceFilterCard onReset={resetFilters} fieldsClassName={`grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 ${office ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
          <label className="form-label min-w-0">
            <span className="block mb-1">Academic semester</span>
            <PortalSelect
              value={filters.semester ?? 'active'}
              onChange={(event) => updateFilters({ semester: event.target.value })}
              className="form-control form-control-sm"
            >
              <option value="active">Active semester</option>
              <option value="all">All semesters</option>
              <option value="unassigned">Legacy / Unassigned</option>
              {report?.filters.availableSemesters.map((semester) => (
                <option key={semester.semesterCode} value={semester.semesterCode}>
                  {semester.semester}
                </option>
              ))}
            </PortalSelect>
          </label>
          {office && (
            <label className="form-label min-w-0">
              <span className="block mb-1">Programme</span>
              <PortalSelect
                value={filters.programme ?? ''}
                onChange={(event) => updateFilters({ programme: event.target.value })}
                className="form-control form-control-sm"
              >
                <option value="">All authorised programmes</option>
                {report?.filters.availableProgrammes.map((programme) => (
                  <option key={programme} value={programme}>{programme}</option>
                ))}
              </PortalSelect>
            </label>
          )}
          <label className="form-label min-w-0">
            <span className="block mb-1">Start date</span>
            <DateField id="workflow-start-date" clearable
              value={filters.startDate ?? ''}
              aria-invalid={!!validationError}
              aria-describedby={validationError ? 'report-date-error' : undefined}
              onChange={value => updateFilters({ startDate: value })}
              size="sm"
            />
          </label>
          <label className="form-label min-w-0">
            <span className="block mb-1">End date</span>
            <DateField id="workflow-end-date" clearable
              value={filters.endDate ?? ''}
              aria-invalid={!!validationError}
              aria-describedby={validationError ? 'report-date-error' : undefined}
              onChange={value => updateFilters({ endDate: value })}
              size="sm"
            />
          </label>
        </WorkspaceFilterCard>
        {validationError && (
          <div id="report-date-error" className="mt-3">
            <AlertMessage type="error" title="Check the report dates" message={validationError} />
          </div>
        )}
      </PortalCard>

      <section aria-label="Export results" className="rounded-2xl border border-slate-200/80 bg-white shadow-3xs">
        <div className="space-y-4 px-5 py-5 sm:px-6">
          <h2 className="section-heading">Export results</h2>

          {matchingReport && (
            <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8">
              <div className="min-w-0">
                <p role="status" className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-600">
                  {matchingCount > 0 && (
                    <>
                      <strong className="text-3xl font-semibold leading-none tabular-nums text-brand-navy">
                        {recordCountFormat.format(matchingCount)}
                      </strong>{' '}
                      {matchingCount === 1 ? 'matching record' : 'matching records'}
                    </>
                  )}
                </p>
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                    <dt className="text-slate-600">Semester</dt>
                    <dd className="break-words font-medium text-brand-navy">{semester}</dd>
                  </div>
                  {programme && (
                    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                      <dt className="text-slate-600">Programme</dt>
                      <dd className="break-words font-medium text-brand-navy">{programme}</dd>
                    </div>
                  )}
                  <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                    <dt className="text-slate-600">Date range</dt>
                    <dd className="break-words font-medium text-brand-navy">{dateRange || 'Any date'}</dd>
                  </div>
                </dl>
              </div>

              <div className="min-w-0 border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-7 md:pt-0">
                {matchingCount === 0 ? (
                  <div role="status">
                    <h3 className="card-value">No matching records</h3>
                    <p className="card-description mt-1">Change the filters to find records.</p>
                  </div>
                ) : matchingSheets.length > 0 && (
                  <table aria-label="Records by workbook sheet" className="w-full text-sm">
                    <thead className="border-b border-slate-200 text-slate-600">
                      <tr>
                        <th scope="col" className="pb-2 text-left font-medium">Workbook contents</th>
                        <th scope="col" className="pb-2 pl-4 text-right font-medium">Records</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-brand-navy">
                      {matchingSheets.map(({ label, total }) => (
                        <tr key={label}>
                          <th scope="row" className="py-2 text-left font-medium">{label}</th>
                          <td className="py-2 pl-4 text-right font-semibold tabular-nums">{recordCountFormat.format(total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
          {validationError ? (
            <p className="card-description" role="status">Correct the date range to see the results.</p>
          ) : reportPending ? (
            <LoadingState message="Finding matching records…" className="!py-4" />
          ) : error && (
            <ErrorState compact title="Couldn’t load export results" message={error} onRetry={loadReport} />
          )}
        </div>
        <footer className="flex justify-end px-5 pb-5 sm:px-6">
          <PortalButton variant="primary" icon={Download} onClick={exportWorkbook} isLoading={exporting} disabled={!matchingReport}>
            Download XLSX
          </PortalButton>
        </footer>
      </section>
    </div>
  );
};

const RoutedWorkflowReports = (props: WorkflowReportsProps) => (
  <WorkflowReportsContent {...props} route={useSearchParams()} />
);

export const WorkflowReports: React.FC<WorkflowReportsProps> = props => {
  const routed = useInRouterContext();
  return (
    <DecisionFeedbackProvider scopeKey="workflow-reports">
      {routed ? <RoutedWorkflowReports {...props} /> : <WorkflowReportsContent {...props} />}
    </DecisionFeedbackProvider>
  );
};
