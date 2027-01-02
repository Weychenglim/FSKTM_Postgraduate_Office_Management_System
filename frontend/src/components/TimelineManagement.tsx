import {DecisionFeedbackProvider, useDecisionFeedback} from './DecisionFeedback';
import { PortalSelect } from './PortalSelect';
import { DecisionDialog } from './DecisionDialog';
import { LinkedPeriodStatus } from './LinkedPeriodStatus';
import { completeDecision, publishSavedDecision, savedDecisionFeedback } from '../utils/decisionSubmission';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Plus, CalendarDays, ListChecks, History, Trash2, Send
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { APP_ROUTES } from '../constants/routes';
import {
  createTimelineEntry,
  deleteTimelineEntry,
  getActiveTimeline,
  getAcademicSemesters,
  getTimelineAuditPage,
  timelineEntryToLegacy,
  updateTimelineEntry,
  publishTimeline,
} from '../services';
import { AcademicSemester, ActiveSemesterTimeline, TimelineAuditLog, TimelineEntry } from '../types';
import { EditTimelineEntryDrawer } from './EditTimelineEntryDrawer';
import { PageHeader, PortalButton, StatusBadge } from './PortalPrimitives';
import { TimelineAddEventsModal } from './TimelineAddEventsModal';
import {OfficeToolHeading, OfficeToolViews} from './OfficeToolPrimitives';
import { CoordinatorDataTable } from './CoordinatorBrowsePrimitives';
import { WorkspaceFilterCard, TablePagination, useTablePage } from './RequestWorkspacePrimitives';
import { SemesterTimeline } from './SemesterTimeline';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { paginationRange } from '../utils/pagination';
import {OfficeAcademicSemesterSelect} from './OfficeAcademicSemesterSelect';
import {canEditOperationalSemester, effectiveSemesterStatus, isHistoricalSemester, isOperationalSemester, resolveOperationalSemester} from '../utils/academicSemesters';
import {AlertMessage} from './AlertMessage';

// TimelineEntry now lives in src/types.

interface TimelineManagementProps {
  onBack: () => void;
  backLabel?: string;
  onManageSemesters: () => void;
}

function linkedWindowUrl(entry: TimelineEntry, semesterId: number | null) {
  if (semesterId === null) return undefined;
  const anchor = entry.operationalPeriodId ? `operational-period-${entry.operationalPeriodId}`
    : entry.marksPeriodId ? `marks-period-${entry.marksPeriodId}` : undefined;
  return anchor ? `${APP_ROUTES.dashboardPeriods}?semester=${semesterId}&manage=window#${anchor}` : undefined;
}

const formatDisplayDate = (value?: string) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const actionLabel = (action: TimelineAuditLog['action']) => {
  switch (action) {
    case 'UPLOAD':
      return 'Imported events';
    case 'REPLACE':
      return 'Replaced calendar events';
    case 'PUBLISH':
      return 'Published calendar';
    case 'ADD_ENTRY':
      return 'Added entry';
    case 'EDIT_ENTRY':
      return 'Edited entry';
    case 'EXTEND':
      return 'Extended deadline';
    case 'DELETE_ENTRY':
      return 'Deleted entry';
    default:
      return action;
  }
};

const actionColor = (action: TimelineAuditLog['action']) => {
  switch (action) {
    case 'UPLOAD':
    case 'REPLACE':
      return 'text-[#2563eb]';
    case 'ADD_ENTRY':
      return 'text-[#16a34a]';
    case 'EDIT_ENTRY':
    case 'EXTEND':
      return 'text-[#d97706]';
    case 'DELETE_ENTRY':
      return 'text-[#dc2626]';
    default:
      return 'text-slate-600';
  }
};

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'OS';

function TimelineHistory({ semesterId }: { semesterId: number }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<{ logs: TimelineAuditLog[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    getTimelineAuditPage(semesterId, page, pageSize)
      .then(value => {
        if (!current) return;
        const lastPage = Math.max(1, Math.ceil(value.total / pageSize));
        if (page > lastPage) setPage(lastPage);
        else {
          setResult(value);
          setLoading(false);
        }
      })
      .catch(failure => {
        if (!current) return;
        setError(failure instanceof Error ? failure.message : 'Failed to load timeline history.');
        setLoading(false);
      });
    return () => { current = false; };
  }, [semesterId, page, pageSize, attempt]);

  return <>
    {loading ? <LoadingState message="Loading audit log…" /> : error ? (
      <ErrorState message={error} onRetry={() => setAttempt(value => value + 1)} />
    ) : !result?.total ? <EmptyState title="No timeline updates yet." /> : (
      <CoordinatorDataTable label="Timeline history" columns={['User','Date','Action','Details']} rows={result.logs.map(log => ({key:log.id,cells:[
        <div className="flex items-center gap-3"><span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{initials(log.actorName)}</span><span>{log.actorName}</span></div>,
        formatDisplayDate(log.createdAt), <span className={actionColor(log.action)}>{actionLabel(log.action)}</span>,
        <div>{log.summary}{typeof log.before?.deadlineEnd === 'string' && typeof log.after?.deadlineEnd === 'string' && <p className="card-description mt-1">Deadline: {formatDisplayDate(log.before.deadlineEnd)} → {formatDisplayDate(log.after.deadlineEnd)}</p>}{log.reason && <p className="card-description mt-1 whitespace-pre-wrap">Reason: {log.reason}</p>}</div>
      ]}))} />
    )}
    {result && <TablePagination total={result.total} page={page} pageCount={Math.max(1, Math.ceil(result.total / pageSize))} pageSize={pageSize}
      noun="updates" onPage={setPage} onPageSize={size => {setPageSize(size);setPage(1);}} disabled={loading || !!error} />}
  </>;
}

const TimelineManagementContent: React.FC<TimelineManagementProps> = ({
  onBack,
  backLabel = 'Back to Dashboard',
  onManageSemesters,
}) => {
  const {state} = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const view = requestedView === 'entries' || requestedView === 'history' ? requestedView : 'calendar';

  const feedback = useDecisionFeedback();
  const [savingEntry, setSavingEntry] = useState(false);
  const [completion, setCompletion] = useState<ReturnType<typeof savedDecisionFeedback> | null>(null);
  const savingEntryRef = useRef(false);
  const [publishReview, setPublishReview] = useState<{semesterId: number; token: string; count: number; publishedCount: number; label: string} | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);

  const [loadedEntries, setEntries] = useState<TimelineEntry[]>([]);
  const [loadedTimeline, setTimeline] = useState<ActiveSemesterTimeline | null>(null);
  const [semesters, setSemesters] = useState<AcademicSemester[]>([]);
  const [semestersLoading, setSemestersLoading] = useState(true);
  const [entriesLoading, setLoading] = useState(false);
  const [loadedSemesterId, setLoadedSemesterId] = useState<number | null>(null);
  const [semesterError, setSemesterError] = useState<string | null>(null);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [entrySaveError, setEntrySaveError] = useState<string | null>(null);
  const selectedSemester = resolveOperationalSemester(semesters, searchParams.toString());
  const selectedSemesterId = selectedSemester?.id ?? null;
  const selectedStatus = selectedSemester && effectiveSemesterStatus(selectedSemester);
  const hasSelectedData = selectedSemesterId !== null && selectedSemesterId === loadedSemesterId;
  const timeline = hasSelectedData ? loadedTimeline : null;
  const entries = hasSelectedData ? loadedEntries : [];
  const error = semesterError ?? (hasSelectedData ? entriesError : null);
  const loading = semestersLoading || (selectedSemesterId !== null && (!hasSelectedData || entriesLoading));

  useEffect(() => {
    if (semestersLoading || semesterError || selectedSemesterId === null || searchParams.has('semester')) return;
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      next.set('semester', String(selectedSemesterId));
      if (view === 'calendar') next.delete('view');
      return next;
    }, { replace: true, preventScrollReset: true, state: {...state, preserveScroll: true} });
  }, [searchParams, selectedSemesterId, setSearchParams, state, view, semestersLoading, semesterError]);

  const setView = (nextView: typeof view) => setSearchParams(current => {
    const next = new URLSearchParams(current);
    if (nextView === 'calendar') next.delete('view');
    else next.set('view', nextView);
    if (selectedSemesterId !== null) next.set('semester', String(selectedSemesterId));
    return next;
  }, { preventScrollReset: true, state: {...state, preserveScroll: true} });

  const selectedSemesterRef = useRef(selectedSemesterId);
  selectedSemesterRef.current = selectedSemesterId;
  const loadVersion = useRef(0);
  const semesterLoadVersion = useRef(0);

  const calendarEditable = canEditOperationalSemester(selectedSemester) && !loading && !error && !publishing && !publishReview;

  const loadEntries = useCallback((propagateError = false) => {
    const semesterId = selectedSemesterRef.current;
    const version = ++loadVersion.current;
    if (!semesterId) {
      setTimeline(null);
      setEntries([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setEntriesError(null);
    setTimeline(null);
    setEntries([]);
    return getActiveTimeline(semesterId)
      .then(activeTimeline => {
        if (version !== loadVersion.current || selectedSemesterRef.current !== semesterId) return;
        if (activeTimeline.available && activeTimeline.semesterId != null && activeTimeline.semesterId !== semesterId) {
          throw new Error('The calendar does not belong to the selected semester.');
        }
        setTimeline(activeTimeline);
        setEntries(activeTimeline?.available
          ? activeTimeline.levels.flatMap((group) => group.entries.map(timelineEntryToLegacy))
          : []);
      })
      .catch((e) => {
        if (version === loadVersion.current) setEntriesError(e instanceof Error ? e.message : 'Failed to load calendar events.');
        if (propagateError) throw e;
      })
      .finally(() => { if (version === loadVersion.current && selectedSemesterRef.current === semesterId) { setLoadedSemesterId(semesterId); setLoading(false); } });
  }, []);

  const loadSemesters = useCallback(() => {
    const version = ++semesterLoadVersion.current;
    setSemestersLoading(true);
    setSemesterError(null);
    getAcademicSemesters()
      .then((rows) => {
        if (version !== semesterLoadVersion.current) return;
        setSemesters(rows.filter(isOperationalSemester));
      })
      .catch((loadError) => {
        if (version !== semesterLoadVersion.current) return;
        setSemesterError(loadError instanceof Error ? loadError.message : 'Failed to load academic semesters.');
      }).finally(() => {
        if (version === semesterLoadVersion.current) setSemestersLoading(false);
      });
  }, []);

  useEffect(() => {
    loadSemesters();
    return () => { semesterLoadVersion.current += 1; };
  }, [loadSemesters]);

  useEffect(() => {
    if (selectedSemesterId !== null && selectedSemester) loadEntries();
    return () => { loadVersion.current += 1; };
  }, [loadEntries, selectedSemesterId, selectedStatus]);

  const handleRetry = () => {
    if (semesterError || selectedSemesterRef.current === null) loadSemesters();
    else loadEntries();
  };

  // Search and Filter states
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [roleFilter, setRoleFilter] = useState('All');

  // Filter results update as controls change.
  const hasEntryFilters = searchTerm.trim() || categoryFilter !== 'All' || statusFilter !== 'All' || roleFilter !== 'All';
  const filteredEntries = entries.filter((ent) => {
    const matchSearch = ent.event.toLowerCase().includes(searchTerm.toLowerCase());
    const matchCategory = categoryFilter === 'All' || ent.category === categoryFilter;
    const matchStatus = statusFilter === 'All' || ent.status === statusFilter;
    const matchRole = roleFilter === 'All' || ent.targetRole.includes(roleFilter as any);

    return matchSearch && matchCategory && matchStatus && matchRole;
  });

  // Entry Management Modals & Drawers
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimelineEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState(false);
  const deletingEntryRef = useRef(false);
  const [entryToDelete, setEntryToDelete] = useState<{id: string, name: string} | null>(null);

  const { rows: shownEntries, ...entryPagination } = useTablePage(
    filteredEntries, JSON.stringify([selectedSemesterId, searchTerm, categoryFilter, statusFilter, roleFilter]),
  );
  const entryRange = paginationRange(entryPagination.page, entryPagination.total, entryPagination.pageSize);

  const handleOpenAddModal = () => {
    setEntrySaveError(null);
    setCompletion(null);
    setAddDrawerOpen(true);
  };

  const handleOpenEditModal = (ent: TimelineEntry) => {
    setEntrySaveError(null);
    setEditingEntry(ent);
    setEditDrawerOpen(true);
  };

  const addDialogOpen = useRef(false);
  addDialogOpen.current = addDrawerOpen;
  const closeAddDialog = () => {
    addDialogOpen.current = false;
    setAddDrawerOpen(false);
    if (completion?.tone === 'warning') {
      feedback?.(completion.message, completion.tone, undefined, completion.retryRefresh);
    }
    setCompletion(null);
  };
  const refreshCommitted = async (message: string, fromAddDialog = false) => {
    const outcome = await completeDecision(async () => {}, () => loadEntries(true));
    publishSavedDecision(message, outcome, notice => {
      if (fromAddDialog && addDialogOpen.current) setCompletion(notice);
      else feedback?.(notice.message, notice.tone, undefined, notice.retryRefresh);
    });
  };
  const handleAddEntry = async (newEntryVal: Omit<TimelineEntry, 'id' | 'status'>) => {
    if (savingEntryRef.current) return false;
    setEntrySaveError(null);
    savingEntryRef.current = true; setSavingEntry(true);
    try {
      const saved = await createTimelineEntry(newEntryVal, selectedSemesterId ?? undefined);
      const message = `Calendar event created: "${timelineEntryToLegacy(saved).event}". Saved to draft; publish after review.`;
      void refreshCommitted(message, true);
      return true;
    } catch (e) {setEntrySaveError(e instanceof Error ? e.message : 'Failed to create calendar event.'); return false;}
    finally {savingEntryRef.current = false; setSavingEntry(false);}
  };
  const handleEditEntry = async (updated: Omit<TimelineEntry, 'status'> & { extensionReason?: string; expectedDeadlineEnd?: string }) => {
    if (savingEntryRef.current) return;
    setEntrySaveError(null);
    savingEntryRef.current = true; setSavingEntry(true);
    try {
      await updateTimelineEntry(updated.id, updated, !!(editingEntry?.operationalPeriodId || editingEntry?.marksPeriodId));
      setEditDrawerOpen(false);
      void refreshCommitted('Changes saved. Click Publish calendar to make them visible to your selected audiences.');
    } catch (e) {setEntrySaveError(e instanceof Error ? e.message : 'Failed to update calendar event.');}
    finally {savingEntryRef.current = false; setSavingEntry(false);}
  };

  const handleDeleteEntry = (id: string, name: string) => {
    setEntryToDelete({ id, name });
  };

  const confirmDeleteEntry = async () => {
    if (!entryToDelete || deletingEntryRef.current) return false;
    deletingEntryRef.current = true; setDeletingEntry(true);
    const { id } = entryToDelete;
    try { return await completeDecision(() => deleteTimelineEntry(id), async () => { await loadEntries(true); }); }
    finally { deletingEntryRef.current = false; setDeletingEntry(false); }
  };

  const handleImportSuccess = (importedEvents: TimelineEntry[], importedCount?: number) => {
    setEntries(importedEvents);
    const message = `Import completed! ${importedCount ?? importedEvents.length} entries saved to draft. Publish calendar after review.`;
    return refreshCommitted(message, true);
  };

  const getStatusTone = (status: TimelineEntry['status']) => {
    switch (status) {
      case 'Ended':
        return 'neutral';
      case 'Active':
        return 'info';
      case 'Deadline':
        return 'danger';
      case 'Upcoming':
        return 'warning';
      default:
        return 'neutral';
    }
  };

  return (
    <div id="timeline-management-universe" className="space-y-6 animate-fade-in text-left font-sans text-xs pb-12">



      {/* Head section title with actions buttons Row */}
      <PageHeader
        className="office-tool-heading"
        title="Calendar"
        titleAside={!!selectedSemester && !isHistoricalSemester(selectedSemester) && !loading && !error && <span role="status" className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] leading-4 font-extrabold whitespace-nowrap ${timeline?.publication?.hasUnpublishedChanges ? 'bg-indigo-100/70 text-indigo-800' : timeline?.publication?.publishedAt ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
          <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${timeline?.publication?.hasUnpublishedChanges ? 'bg-indigo-500' : timeline?.publication?.publishedAt ? 'bg-emerald-500' : 'bg-slate-400'}`}/>
          {timeline?.publication?.hasUnpublishedChanges ? 'UNPUBLISHED' : timeline?.publication?.publishedAt ? 'PUBLISHED' : timeline?.available ? 'Publication unavailable' : 'No calendar yet'}
        </span>}
        subtitle="Plan and communicate semester events. Submission windows and extra time are managed in Periods & deadlines."
        backLabel={backLabel}
        onBack={onBack}
        actions={calendarEditable && timeline?.publication?.hasUnpublishedChanges && <section className="md:pt-7" aria-label="Calendar publication">
        <PortalButton variant="primary" size="md" icon={Send} className="min-h-10" isLoading={publishing} disabled={!calendarEditable || !selectedSemester || addDrawerOpen || editDrawerOpen || !!entryToDelete} onClick={() => {
          if (!selectedSemester || !timeline?.publication) return;
          setPublishReview({semesterId: selectedSemester.id, token: timeline.publication.reviewToken, count: entries.length, publishedCount: timeline.publication.publishedCount, label: selectedSemester.label});
        }}>{publishing ? 'Publishing…' : 'Publish calendar'}</PortalButton>
        </section>}
      />

      <OfficeAcademicSemesterSelect id="timeline-academic-semester" dateId="timeline-semester-dates" semesters={semesters} selectedId={selectedSemesterId}
        disabled={savingEntry || deletingEntry || addDrawerOpen || editDrawerOpen || !!entryToDelete || !!publishReview || publishing}
        onChange={id => setSearchParams(current => {
          const next = new URLSearchParams(current);
          next.set('semester', String(id));
          return next;
        }, { preventScrollReset: true, state: {...state, preserveScroll: true} })}/>
      {!loading && !error && !selectedSemester && <AlertMessage type="warning"
        title={searchParams.has('semester') ? 'Semester unavailable' : 'No operational semesters'}
        message={searchParams.has('semester') ? 'The requested semester is unavailable. Choose a semester to continue.' : 'There are no eligible semesters to display.'}
        actions={<PortalButton onClick={onManageSemesters}>Academic semesters</PortalButton>}/>}
      {selectedSemester && isHistoricalSemester(selectedSemester) && <AlertMessage type="info"
        title={selectedStatus === 'EXPIRED' ? 'Semester ended' : 'Semester closed'}
        message={selectedStatus === 'EXPIRED' ? 'This semester has ended. Its calendar is available for historical review.' : 'This semester is closed. Its calendar is available for review only.'}/>}
      {(selectedSemester || loading || error) && <>
      <OfficeToolViews<typeof view> appearance="workspace" label="Calendar views" value={view} onChange={setView} options={[{value:'calendar',label:'Calendar',icon:CalendarDays},{value:'entries',label:'Entries',icon:ListChecks},{value:'history',label:'History',icon:History}]}/>
      {view==='calendar' && <SemesterTimeline timeline={timeline} loading={loading} error={error} onRetry={handleRetry} actions={<PortalButton variant="primary" size="sm" icon={Plus} disabled={!calendarEditable} onClick={handleOpenAddModal}>Add events</PortalButton>} />}
      <section hidden={view!=='entries'} id="timeline-records-box" className="timeline-workspace-table rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><OfficeToolHeading icon={ListChecks}>Timeline entries</OfficeToolHeading><PortalButton variant="primary" size="sm" icon={Plus} disabled={!calendarEditable} onClick={handleOpenAddModal}>Add events</PortalButton></div>
        <WorkspaceFilterCard onReset={() => { setSearchTerm(''); setCategoryFilter('All'); setStatusFilter('All'); setRoleFilter('All'); entryPagination.onPage(1); }}>
          <label className="form-label min-w-0">Find an event<input type="search" placeholder="Search event name" className="form-control form-control-sm mt-1" value={searchTerm} onChange={event => setSearchTerm(event.target.value)} /></label>
          <label className="form-label min-w-0">Category<PortalSelect className="form-control form-control-sm mt-1" value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="All">All categories</option><option value="Research Project (P1)">Research Project (P1)</option><option value="Research Project (P2)">Research Project (P2)</option></PortalSelect></label>
          <label className="form-label min-w-0">Status<PortalSelect className="form-control form-control-sm mt-1" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="All">All statuses</option>{['Ended','Active','Deadline','Upcoming'].map(status => <option key={status}>{status}</option>)}</PortalSelect></label>
          <label className="form-label min-w-0">Audience<PortalSelect className="form-control form-control-sm mt-1" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="All">All audiences</option><option value="STUDENT">Student</option><option value="LECTURER">Lecturer</option></PortalSelect></label>
        </WorkspaceFilterCard>
        {loading ? <LoadingState message="Loading timeline…" /> : error ? <ErrorState message={error} onRetry={handleRetry} /> : !filteredEntries.length ? (
          <EmptyState announce title={hasEntryFilters ? 'No events match your filters.' : 'No timeline events yet.'}
            description={hasEntryFilters ? 'Change or clear the filters to see more events.' : undefined} />
        ) : <>
          <p role="status" className="card-description">{`Showing ${entryRange.start}–${entryRange.end} of ${filteredEntries.length} events`}</p>
          <CoordinatorDataTable label="Timeline entries" columns={['Event','Category','Schedule','Audience','Status','Action']} rows={shownEntries.map(ent => ({key:ent.id, cells:[
              ent.event, ent.category,
              <dl className="grid lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-x-3 lg:gap-y-1">
                <dt className="text-xs font-medium text-slate-500">Starts</dt>
                <dd className="mb-1 lg:mb-0 lg:whitespace-nowrap">{ent.startDate}</dd>
                <dt className="text-xs font-medium text-slate-500">Ends</dt>
                <dd className="lg:whitespace-nowrap">{ent.endDate}</dd>
              </dl>,
              <div className="flex flex-wrap gap-1.5">{ent.targetRole.map(role => <StatusBadge key={role} tone="neutral">{role === 'STUDENT' ? 'Student' : role === 'LECTURER' ? 'Lecturer' : role}</StatusBadge>)}</div>,
              ent.linkedPeriodStatus ? <LinkedPeriodStatus status={ent.linkedPeriodStatus} compact/> : <StatusBadge tone={getStatusTone(ent.status)} dot pulse={ent.status==='Deadline'}>{ent.status}</StatusBadge>,
              <div className="timeline-entry-actions flex flex-wrap items-center gap-2">
                <PortalButton size="sm" disabled={!calendarEditable} onClick={() => handleOpenEditModal(ent)}>Edit event</PortalButton>
                <PortalButton size="sm" variant="dangerSolid" icon={Trash2} title={`Delete ${ent.event}`} className="timeline-delete-button" aria-label={`Delete ${ent.event}`} disabled={!calendarEditable} onClick={() => handleDeleteEntry(ent.id, ent.event)} />
              </div>,
            ]}))} />
          <TablePagination {...entryPagination} noun="events" />
        </>}
      </section>
      <section hidden={view!=='history'} id="recent-timeline-updates-card" className="timeline-workspace-table rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-5">
        <OfficeToolHeading icon={History}>Recent timeline updates</OfficeToolHeading>
        {loading ? <LoadingState message="Loading audit log…" /> : error ? <ErrorState message={error} onRetry={handleRetry} /> :
          selectedSemester && view === 'history' ? <TimelineHistory key={selectedSemester.id} semesterId={selectedSemester.id} /> :
          <EmptyState title="No timeline updates yet." />}
      </section>

      </>}
      {selectedSemester && <TimelineAddEventsModal isOpen={addDrawerOpen}
        completion={completion}
        onCompletionRefreshed={() => setCompletion(savedDecisionFeedback('Latest calendar loaded.'))}
        error={entrySaveError} busy={savingEntry}
        onClose={closeAddDialog} onSave={handleAddEntry}
        onImportSuccess={handleImportSuccess}
        semesterId={selectedSemester.id} semesterLabel={selectedSemester.label}
      />}

      {/* Edit Timeline Slide-in Drawer */}
      <EditTimelineEntryDrawer
        error={entrySaveError}
        busy={savingEntry}
        isOpen={editDrawerOpen}
        onClose={() => {
          setEditDrawerOpen(false);
          setEditingEntry(null);
        }}
        entry={editingEntry}
        onSave={handleEditEntry}
        managePeriodUrl={editingEntry ? linkedWindowUrl(editingEntry, selectedSemesterId) : undefined}
        timelineLabel={selectedSemester?.label ?? 'the active calendar'}
      />

      {/* Delete Confirmation Modal */}
      <DecisionDialog isOpen={!!publishReview} decisionKey={`publish-${publishReview?.semesterId}`} title="Publish calendar?" kind="review"
        message={<div className="space-y-4">
          <p>Publish the calendar for <strong className="text-slate-900">{publishReview?.label}</strong> to its selected audiences?</p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 space-y-2">
            <p><strong className="text-slate-900">{publishReview?.count}</strong> draft {publishReview?.count === 1 ? 'event' : 'events'} will be published.</p>
            <p><strong className="text-slate-900">{publishReview?.publishedCount}</strong> currently published {publishReview?.publishedCount === 1 ? 'event' : 'events'} will be replaced.</p>
          </div>
          <p>Submission windows will remain unchanged.</p>
        </div>}
        confirmLabel="Publish calendar" successMessage="Calendar published. Selected audiences will see it on their next refresh."
        busy={publishing} onClose={() => {if (!publishingRef.current) setPublishReview(null);}}
        onReload={async () => {await loadEntries(true);}}
        onConfirm={async () => {
          if (!publishReview || publishingRef.current) return false;
          publishingRef.current = true; setPublishing(true);
          try {return await completeDecision(() => publishTimeline(publishReview.semesterId, publishReview.token), async () => {await loadEntries(true);});}
          finally {publishingRef.current = false; setPublishing(false);}
        }}/>
      <DecisionDialog kind="confirmation" tone="danger" decisionKey={entryToDelete?.id} successMessage="Calendar event removed from draft. Publish calendar to update audiences." onReload={async () => { await loadEntries(true); }} isOpen={!!entryToDelete} title="Delete calendar event?" message={<>Remove <strong>{entryToDelete?.name}</strong> from the calendar draft? The published event remains visible until you publish this change.</>} confirmLabel="Delete event" busy={deletingEntry} onConfirm={confirmDeleteEntry} onClose={() => { if (!deletingEntryRef.current) setEntryToDelete(null); }} />

    </div>
  );
};

export const TimelineManagement: React.FC<TimelineManagementProps> = props => <DecisionFeedbackProvider scopeKey="calendar"><TimelineManagementContent {...props}/></DecisionFeedbackProvider>;
