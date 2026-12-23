/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Award,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ListChecks,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import type { DashboardTask } from '../types';
import {
  formatDeadlineText,
  formatWaitingText,
} from '../utils/workflowAgeing';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import type { ActionFilters, ActionGroup, ActionPage } from '../services/timelineApi';
import { PortalModal, useModalTitle } from './PortalModal';
import { PortalSelect } from './PortalSelect';
import { TablePagination } from './RequestWorkspacePrimitives';
import { useOfficeRead } from './useOfficeRead';
import { PortalButton, StatusBadge, getStatusBadgeTone } from './PortalPrimitives';

interface MonitoringTasksCardProps {
  student?: boolean;
  title?: string;
  onTaskClick?: (task: DashboardTask) => void;
  className?: string;
}

interface MonitoringTasksCardContainerProps extends MonitoringTasksCardProps {
  projectStage?: string | null;
}

interface MonitoringTasksCardViewProps extends MonitoringTasksCardProps {
  tasks: DashboardTask[];
  total?: number;
  counts?: ActionPage['counts'];
  group?: ActionGroup;
  onGroup?: (group: ActionGroup) => void;
  onOpen?: () => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function useActions(filters: ActionFilters, projectStage?: string | null) {
  return useOfficeRead(useCallback(async () => {
    const { getDashboardTasks } = await import('../services/timelineApi');
    return getDashboardTasks(filters);
  }, [filters, projectStage]));
}

const iconForTask = (task: DashboardTask): LucideIcon => {
  if (task.targetModule === 'SUPERVISOR_APPOINTMENTS') return UserCheck;
  if (task.targetModule === 'PANEL_APPOINTMENTS') return Award;
  if (task.targetModule === 'MARKS') return ClipboardCheck;
  if (task.targetModule === 'DASHBOARD') return CalendarDays;
  return ListChecks;
};

const taskMetadataText = (task: DashboardTask): string => {
  if (
    task.waitingOn
    || task.waitingSince
    || (task.waitingDays !== null && task.waitingDays !== undefined)
  ) {
    return formatWaitingText(task);
  }

  if (task.deadlineState) {
    return formatDeadlineText(task);
  }

  return task.statusText;
};

const previewSize = 5;

function ActionGroups({ student, group, counts, onGroup }: Pick<MonitoringTasksCardViewProps, 'student' | 'group' | 'counts' | 'onGroup'>) {
  if (!counts || !onGroup) return null;
  const labels: Record<ActionGroup, string> = {
    all: 'All', action: student ? 'My actions' : 'Requires action',
    waiting: 'Waiting on others', upcoming: student ? 'Upcoming deadlines' : 'Upcoming',
  };
  return <div role="group" aria-label="Action groups" className="mt-3 flex flex-wrap gap-x-5 border-b border-slate-200">
    {(Object.keys(labels) as ActionGroup[]).map(key => (
      (key === 'all' || key === group || counts[key]) ?
        <button key={key} type="button" aria-pressed={key === group} onClick={() => onGroup(key)}
          className={`py-2 text-xs font-semibold border-b-2 cursor-pointer hover:text-indigo-800 ${key === group ? 'border-indigo-600 text-indigo-800' : 'border-transparent text-slate-600'}`}>
          {labels[key]} ({counts[key] ?? 0})
        </button> : null
    ))}
  </div>;
}

function ActionRows({ tasks, onTaskClick }: Pick<MonitoringTasksCardViewProps, 'tasks' | 'onTaskClick'>) {
  return <div className="divide-y divide-slate-100">
    {tasks.map(task => {
      const Icon = iconForTask(task);
      return <button key={task.id} type="button" onClick={() => onTaskClick?.(task)}
        className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-slate-50 cursor-pointer">
        <span className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 hidden sm:flex items-center justify-center text-slate-500 shrink-0">
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="flex flex-1 min-w-0 flex-col items-start gap-1.5 md:flex-row md:items-center md:justify-between md:gap-4">
          <span className="card-value leading-snug min-w-0 [overflow-wrap:anywhere]">
            {task.name}
            {task.context && <span className="ml-2 text-xs font-medium text-slate-500">{task.context}</span>}
          </span>
          <StatusBadge tone={getStatusBadgeTone(task.status)} className="max-w-full md:shrink-0 md:max-w-[50%] max-md:normal-case max-md:tracking-normal max-md:rounded-lg [overflow-wrap:anywhere]">
            {taskMetadataText(task)}
          </StatusBadge>
        </span>
        <ChevronRight size={16} aria-hidden="true" className="text-slate-400 shrink-0" />
      </button>;
    })}
  </div>;
}

function Results({ tasks, loading, error, onRetry, onTaskClick, emptyTitle }: MonitoringTasksCardViewProps & { emptyTitle: string }) {
  if (loading) return <LoadingState message="Loading action centre..." className="py-10" />;
  if (error) return <ErrorState message={error} onRetry={onRetry} className="py-10" />;
  if (!tasks.length) return <EmptyState icon={ListChecks} title={emptyTitle} className="py-10" />;
  return <ActionRows tasks={tasks} onTaskClick={onTaskClick} />;
}

export const MonitoringTasksCardView: React.FC<MonitoringTasksCardViewProps> = props => {
  const { title = 'Action Centre', tasks, total = tasks.length, loading, error, className = '', onOpen } = props;
  const visible = tasks.slice(0, previewSize);
  return <section id="dashboard-action-centre" aria-labelledby="dashboard-action-centre-title"
    className={`bg-white border border-slate-200 rounded-lg p-3 sm:p-5 shadow-sm text-left font-sans ${className}`}>
    <div className="flex items-center justify-between gap-3">
      <h2 id="dashboard-action-centre-title" className="section-label">{title}</h2>
      {!loading && !error && <StatusBadge tone="neutral" className="shrink-0">
        {total > visible.length ? `${visible.length} of ${total}` : visible.length} {total === 1 ? 'item' : 'items'}
      </StatusBadge>}
    </div>
    <ActionGroups {...props} />
    <Results {...props} tasks={visible} emptyTitle="No actions waiting" />
    {onOpen && !loading && !error && (props.counts?.all ?? total) > 0 &&
      <div className="flex justify-end border-t border-slate-100 pt-2">
        <PortalButton size="sm" variant="ghost" onClick={onOpen} icon={ChevronRight} iconPosition="right">View all actions</PortalButton>
      </div>}
  </section>;
};

function AllActions({ student, onTaskClick, onClose }: MonitoringTasksCardProps & { onClose: () => void }) {
  const titleId = useModalTitle();
  const [filters, setFilters] = useState<ActionFilters>({ group: 'all', page: 1, pageSize: 10 });
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useActions(filters);
  const change = (patch: Partial<ActionFilters>) => setFilters(prev => ({ ...prev, page: 1, ...patch }));
  useEffect(() => {
    if (search === (filters.search ?? '')) return;
    const timer = setTimeout(() => change({ search }), 300);
    return () => clearTimeout(timer);
  }, [search, filters.search]);

  return <PortalModal isOpen onClose={onClose} labelledBy={titleId} className="max-w-4xl p-4 sm:p-6">
    <div className="flex items-center justify-between">
      <h2 id={titleId} className="section-heading">All actions</h2>
      <button type="button" aria-label="Close actions" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100"><X size={18} /></button>
    </div>
    <ActionGroups student={student} counts={data?.counts} group={filters.group} onGroup={group => change({ group })} />
    {!student && <div className="my-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <input type="search" aria-label="Search student or task" placeholder="Search student or task" maxLength={150}
        className="form-control min-w-0" value={search} onChange={event => setSearch(event.target.value)} />
      <PortalSelect className="form-control" aria-label="Category" value={filters.category ?? ''} onChange={event => change({ category: event.target.value })}>
        <option value="">All categories</option>
        {data?.categories?.map(category => <option key={category} value={category}>{category}</option>)}
      </PortalSelect>
      <PortalSelect className="form-control" aria-label="Deadline status" value={filters.state ?? ''} onChange={event => change({ state: event.target.value })}>
        <option value="">All statuses</option>
        <option value="PENDING">Pending without deadline</option>
        <option value="OVERDUE">Overdue</option>
        <option value="DUE_TODAY">Due today</option>
        <option value="UPCOMING">Future deadline</option>
      </PortalSelect>
      <PortalSelect className="form-control" aria-label="Sort actions" value={filters.sort ?? 'priority'} onChange={event => change({ sort: event.target.value })}>
        <option value="priority">Priority first</option>
        <option value="oldest">Longest waiting first</option>
        <option value="deadline">Earliest deadline</option>
      </PortalSelect>
    </div>}
    <Results tasks={data?.tasks ?? []} loading={loading} error={error} onRetry={reload}
      emptyTitle="No matching actions" onTaskClick={task => { onClose(); onTaskClick?.(task); }} />
    {data && !error && !loading && <TablePagination page={data.page} pageCount={Math.ceil(data.total / data.pageSize)}
      total={data.total} pageSize={data.pageSize} noun="actions" onPage={page => change({ page })} onPageSize={pageSize => change({ pageSize })} />}
  </PortalModal>;
}

export const MonitoringTasksCard: React.FC<MonitoringTasksCardContainerProps> = ({ projectStage, ...props }) => {
  const [filters, setFilters] = useState<ActionFilters>({ group: 'all', page: 1, pageSize: previewSize });
  const [open, setOpen] = useState(false);
  const { data, loading, error, reload } = useActions(filters, projectStage);
  return <>
    <MonitoringTasksCardView {...props} tasks={data?.tasks ?? []} total={data?.total}
      counts={data?.counts} group={filters.group} onGroup={group => setFilters({ ...filters, group })}
      loading={loading} error={error} onRetry={reload} onOpen={() => setOpen(true)} />
    {open && <AllActions key={projectStage} {...props} onClose={() => setOpen(false)} />}
  </>;
};
