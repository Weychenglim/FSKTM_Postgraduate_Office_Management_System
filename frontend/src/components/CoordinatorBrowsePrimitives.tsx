import { DateField } from './DateFields';
import { PortalSelect } from './PortalSelect';
import { useReturnToFocusReload } from '../utils/returnToFocus';
import {useStaffSupervisorBrowse} from './StaffSupervisorBrowseContext';
import React, { useEffect, useRef, useState } from 'react';
import { useListState } from './ListState';
import { requestStatusLabel } from '../utils/lecturerRequests';
import { TablePagination, WorkspaceFilterCard } from './RequestWorkspacePrimitives';
import type { BrowsePage, BrowseParams } from '../services/coordinatorWorkspaceApi';

export function useCoordinatorFilters(key: string, initialSort = 'waiting', initial: BrowseParams = {}, singleDate = false) {
  const [q, setQ] = useListState(key, 'search', String(initial.q ?? ''));
  const [programme, setProgramme] = useListState(key, 'programme', String(initial.programme ?? ''));
  const [semester, setSemester] = useListState(key, 'semester', String(initial.semester ?? ''));
  const [type, setType] = useListState(key, 'type', 'all');
  const [status, setStatus] = useListState(key, 'status', String(initial.status ?? ''));
  const [from, setFrom] = useListState(key, 'from', String(initial.from ?? ''));
  const [savedTo, setTo] = useListState(key, 'to', String(initial.to ?? ''));
  const [sort, setSort] = useListState(key, 'sort', initialSort);
  const [page, setPage] = useListState(key, 'page', 1);
  const [size, setSize] = useListState(key, 'size', 10);
  const to = singleDate ? '' : savedTo;
  const change = (setter: (value: string) => void) => (value: string) => { setter(value); setPage(1); };
  const reset = () => { setQ(''); setProgramme(''); setSemester(''); setType('all'); setStatus(''); setFrom(''); setTo(''); setSort(initialSort); setPage(1); };
  return { q, programme, semester, type, status, from, to, sort, page, size, setPage, setSize, setStatus, setFrom, setTo, setSort, change, setQ, setProgramme, setSemester, setType, reset,
    params: {q, programme, semester, type, status, from, to, sort, page, size} as BrowseParams };
}
export type CoordinatorFilters = ReturnType<typeof useCoordinatorFilters>;
export type CoordinatorFilterControls = Pick<CoordinatorFilters, 'q'|'programme'|'semester'|'type'|'status'|'from'|'to'|'sort'|'setPage'|'setStatus'|'setFrom'|'setTo'|'setSort'|'change'|'setQ'|'setProgramme'|'setSemester'|'setType'|'reset'>;
export function CoordinatorFiltersBar({ filters: f, facets, history = false, requests = false, typeOptions, allProgrammesLabel, searchLabel = 'Find a request', searchPlaceholder = 'Student, matric number or supervisor', typeLabel = 'Request type', semesterLabel='Semester', dateLabel, sortOptions, includeStatusAndDates = true, includeEndDate = true, showStatus = includeStatusAndDates, statusFieldLabel = 'Status', statusLabel = requestStatusLabel, extraFilters, actions }: { actions?: React.ReactNode; extraFilters?: React.ReactNode; filters: CoordinatorFilterControls; facets?: BrowsePage<unknown>['facets']; history?: boolean; requests?: boolean; typeOptions?: [string,string][]; allProgrammesLabel?: string; searchLabel?: string; searchPlaceholder?: string; typeLabel?: string; semesterLabel?:string; dateLabel?: string; sortOptions?: [string,string][]; includeStatusAndDates?: boolean; includeEndDate?: boolean; showStatus?: boolean; statusFieldLabel?:string; statusLabel?: (value: string) => string }) {
  const {office}=useStaffSupervisorBrowse();
  const dateCaption = dateLabel ?? (history ? 'Outcome' : 'Submitted');
  return <WorkspaceFilterCard onReset={f.reset} actions={actions}>
      <label className="form-label min-w-0">{searchLabel}<input className="form-control form-control-sm mt-1" type="search" value={f.q} placeholder={searchPlaceholder} onChange={event => f.change(f.setQ)(event.target.value)} /></label>
      {extraFilters}
      <label className="form-label min-w-0">Programme<PortalSelect className="form-control form-control-sm mt-1" value={f.programme} onChange={e => f.change(f.setProgramme)(e.target.value)}><option value="">{allProgrammesLabel ?? (office?"All programmes":"All managed programmes")}</option>{facets?.programmes.map(value => <option key={value}>{value}</option>)}</PortalSelect></label>
      <label className="form-label min-w-0">{semesterLabel}<PortalSelect semesterMenu className="form-control form-control-sm mt-1" value={f.semester} onChange={e => f.change(f.setSemester)(e.target.value)}><option value="">All {semesterLabel==='Semester'?'semesters':'intake semesters'}</option>{facets?.semesters.map(value => <option key={value}>{value}</option>)}</PortalSelect></label>
      {typeOptions ? <label className="form-label min-w-0">{typeLabel}<PortalSelect className="form-control form-control-sm mt-1" value={f.type} onChange={e => f.change(f.setType)(e.target.value)}>{typeOptions.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</PortalSelect></label> : null}
      {showStatus ? <label className="form-label min-w-0">{statusFieldLabel}<PortalSelect className="form-control form-control-sm mt-1" value={f.status} onChange={e => f.change(f.setStatus)(e.target.value)}><option value="">All statuses</option>{facets?.statuses.map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</PortalSelect></label> : null}
      {includeStatusAndDates ? <>
        <label className="form-label min-w-0">{dateCaption} on or after<DateField aria-label={`${dateCaption} on or after`} clearable size="sm" className="mt-1" value={f.from} onChange={f.change(f.setFrom)} /></label>
        {includeEndDate ? <label className="form-label min-w-0">{dateCaption} on or before<DateField aria-label={`${dateCaption} on or before`} clearable size="sm" className="mt-1" value={f.to} onChange={f.change(f.setTo)} /></label> : null}
      </> : null}
      {!sortOptions || sortOptions.length > 1 ? <label className="form-label min-w-0">Sort by<PortalSelect className="form-control form-control-sm mt-1" value={f.sort} onChange={e => f.change(f.setSort)(e.target.value)}>{sortOptions ? sortOptions.map(([value,label]) => <option value={value} key={value}>{label}</option>) : <>{requests && !history ? <option value="waiting">Longest waiting at this stage</option> : null}<option value="newest">{history ? 'Recently recorded' : 'Newest first'}</option><option value="oldest">Oldest first</option></>}</PortalSelect></label> : null}
  </WorkspaceFilterCard>;
}
export function useCoordinatorPage<T>(loader: (params: BrowseParams) => Promise<BrowsePage<T>>, params: BrowseParams, refreshVersion = 0, enabled = true) {
  const [data, setData] = useState<BrowsePage<T> | null>(null), [loading,setLoading] = useState(true), [error,setError] = useState<string | null>(null), [retry,setRetry] = useState(0);
  const [dataQuery, setDataQuery] = useState<string | null>(null);
  const version = useRef(0); const serialized = JSON.stringify(params);
  useEffect(() => { if (!enabled) {setLoading(false);return;} const token = ++version.current; setLoading(true); setError(null); const timer = window.setTimeout(() => {
    loader(JSON.parse(serialized)).then(result => { if(token === version.current) {setData(result);setDataQuery(serialized);} }).catch(reason => { if(token === version.current) {setData(null);setError(reason instanceof Error ? reason.message : 'Records could not be loaded.');} }).finally(() => {if(token === version.current)setLoading(false);});
  },150); return () => {window.clearTimeout(timer);version.current += 1;}; }, [loader,serialized,refreshVersion,retry,enabled]);
  useReturnToFocusReload(() => setRetry(value => value + 1), enabled && !loading);
  return {data,dataQuery,loading,error,reload:()=>setRetry(value=>value+1)};
}
export function CoordinatorPageFooter({data,filters,noun}: {data: BrowsePage<unknown> | null; filters: CoordinatorFilters; noun:string}) {
 return data ? <TablePagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} noun={noun} onPage={filters.setPage} onPageSize={size=>{filters.setSize(size);filters.setPage(1);}} /> : null;
}
export function CoordinatorDataTable({ label, columns, rows }: {label:string; columns:string[];rows:{key:string|number;cells:React.ReactNode[]}[]}) {
 return <table aria-label={label} role="table" className="data-table block table-fixed lg:table"><thead role="rowgroup" className="hidden lg:table-header-group"><tr role="row" className="data-thead">{columns.map(column=><th role="columnheader" scope="col" className={`data-th ${column==='Action'?'text-left':''}`} key={column}>{column}</th>)}</tr></thead><tbody role="rowgroup" className="block space-y-3 lg:table-row-group lg:space-y-0">{rows.map(row=><tr role="row" className="data-row grid grid-cols-2 rounded-xl border border-slate-200 lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0" key={row.key}>{row.cells.map((cell,index)=><td role="cell" key={columns[index]} className={`${index===0?'data-td-strong':'data-td'} block min-w-0 break-words lg:table-cell ${index===0||index===row.cells.length-1?'col-span-2':columns[index]==='Outcome'?'max-sm:col-span-2':''} ${columns[index]==='Action'?'text-left [&>div]:justify-start':''}`}><span className="card-label mb-1 block lg:hidden">{columns[index]}</span>{cell}</td>)}</tr>)}</tbody></table>;
}
