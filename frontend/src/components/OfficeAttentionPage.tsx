import React,{useCallback,useEffect,useState} from 'react';
import {useLocation,useSearchParams} from 'react-router';
import {getOfficeAttention} from '../services/officeAttentionApi';
import {officeAttentionRecordRoute} from '../utils/officeAttention';
import {formatWaitingText} from '../utils/workflowAgeing';
import {formatMalaysiaDate} from '../utils/malaysiaDateTime';
import {PageHeader,PortalButton,StatusBadge} from './PortalPrimitives';
import {PortalSelect} from './PortalSelect';
import {OfficeToolSection} from './OfficeToolPrimitives';
import {CoordinatorDataTable} from './CoordinatorBrowsePrimitives';
import {TablePagination,WorkspaceFilterActions} from './RequestWorkspacePrimitives';
import {LoadingState,ErrorState,EmptyState} from './StateViews';
import {useOfficeRead} from './useOfficeRead';
import {useListState} from './ListState';
import {useReturnToFocusReload} from '../utils/returnToFocus';

export function OfficeAttentionPage({onBack,onOpen}:{onBack:()=>void;onOpen:(route:string)=>void}) {
  const location=useLocation();
  const [,setParams]=useSearchParams();
  const [savedSearch,setSavedSearch]=useListState('OfficeAttention','search','');
  const query=location.search||savedSearch;
  const values=new URLSearchParams(query);
  const search=values.get('q')||'';
  const [debouncedSearch,setDebouncedSearch]=useState(search);
  useEffect(()=>{
    if(search===debouncedSearch)return;
    const timer=window.setTimeout(()=>setDebouncedSearch(search),200);
    return ()=>window.clearTimeout(timer);
  },[search,debouncedSearch]);
  const searchPending=search!==debouncedSearch;
  const requestKey=JSON.stringify(Object.fromEntries(['q','category','responsibility','programme','page','size'].map(key=>[key,key==='q'?debouncedSearch:values.get(key)||''])));
  const read=useCallback(()=>getOfficeAttention(JSON.parse(requestKey)),[requestKey]);
  const result=useOfficeRead(read);
  useReturnToFocusReload(()=>void result.reload(),!result.loading&&!searchPending);
  useEffect(()=>{
    if(!location.search&&savedSearch)setParams(savedSearch,{replace:true});
    else if(location.search)setSavedSearch(location.search);
  },[location.search,savedSearch,setSavedSearch,setParams]);
  const change=(key:string,value:string)=>{
    const next=new URLSearchParams(query);next.delete('view');
    if(value)next.set(key,value);else next.delete(key);
    if(key!=='page')next.delete('page');
    // An explicit all-view keeps remembered filters from restoring after Clear filters.
    if(!next.size)next.set('view','all');
    setParams(next,{replace:true});
  };
  const data=result.data;
  const hasFilters = Boolean(values.get('q')?.trim() || values.get('responsibility') || values.get('category') || values.get('programme'));
  const categoryLabel=(key:string)=>data?.categories.find(category=>category.value===key)?.label||key;
  return <div className="space-y-6" id="office-attention-workspace">
    <PageHeader className="office-tool-heading" title="Needs attention" subtitle="Review outstanding issues and monitor records waiting on others." backLabel="Back to Dashboard" onBack={onBack}/>
    <OfficeToolSection title="Attention records">
      <details className="mx-4 mt-3 sm:mx-5">
        <summary className="card-value w-fit cursor-pointer rounded py-2 focus-visible:outline-2 focus-visible:outline-blue-600">What appears here?</summary>
        <ul className="card-description mt-1 list-disc space-y-1 pl-5">
          <li>Routine requests waiting on others appear after five calendar days at their current stage, including requests from earlier semesters.</li>
          <li>Lecturer capacity issues for the active semester, such as missing limits, workloads over the limit, or temporary unavailability.</li>
          <li>Unsubmitted evaluations for the active semester or with individual extra time still open.</li>
        </ul>
      </details>
      <div className="office-tool-filters m-4 grid gap-3 rounded-xl border border-slate-200 sm:m-5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="form-label sm:col-span-2 lg:col-span-3">Find a record<input type="search" className="form-control form-control-sm mt-1" placeholder="Name, record number or programme" value={values.get('q')||''} onChange={event=>change('q',event.target.value)}/></label>
        <label className="form-label">Responsibility<PortalSelect className="form-control form-control-sm mt-1" value={values.get('responsibility')||''} onChange={event=>change('responsibility',event.target.value)}><option value="">All responsibilities</option><option value="review">For Office review</option><option value="waiting">Waiting on others</option></PortalSelect></label>
        <label className="form-label">Category<PortalSelect className="form-control form-control-sm mt-1" value={values.get('category')||''} onChange={event=>change('category',event.target.value)}><option value="">All categories</option>{data?.categories.map(category=><option key={category.value} value={category.value}>{category.label}</option>)}</PortalSelect></label>
        <label className="form-label">Programme<PortalSelect className="form-control form-control-sm mt-1" value={values.get('programme')||''} onChange={event=>change('programme',event.target.value)}><option value="">All programmes / faculty-wide</option>{data?.programmes.map(programme=><option key={programme} value={programme}>{programme}</option>)}</PortalSelect></label>
        <div className="sm:col-span-2 lg:col-span-3"><WorkspaceFilterActions onReset={()=>setParams({view:'all'},{replace:true})}/></div>
      </div>
      <div className="p-4 sm:p-5 space-y-5">
        {result.loading||searchPending?<LoadingState message="Loading attention records…"/>:result.error?<ErrorState message={result.error} onRetry={result.reload}/>:!data?.results.length?<EmptyState announce title={hasFilters ? 'No matching attention records' : 'No records need attention'} description={hasFilters ? 'Try another category or clear the filters.' : undefined}/>:<>
          <div className="office-attention-records"><CoordinatorDataTable label="Office attention records" columns={['Record','Reason for attention','Responsibility','Programme','Action']} rows={data.results.map(row=>{
            const isWaiting = row.responsibility === 'waiting';
            const waitingText = formatWaitingText(row);
            const evaluation = row.recordType === 'EVALUATION_TASK';
            const deadline = evaluation && row.dueAt ? formatMalaysiaDate(row.dueAt) : null;
            const reason = row.needsLateSubmissionDecision ? 'Decide whether to allow late submission'
              : evaluation ? 'Unsubmitted evaluation' : categoryLabel(row.category);
            const urgent = row.urgency === 'overdue' || row.urgency === 'blocking';
            const badgeLabel = row.urgency === 'overdue' ? 'Overdue'
              : row.urgency === 'due' ? 'Due today'
              : row.urgency === 'blocking' ? 'Blocking issue'
              : row.category === 'calendar' ? 'Setup required' : row.statusText || 'Review required';
            const officeFollowUp = evaluation && !row.needsLateSubmissionDecision;

            return {
              key:row.id,
              cells:[
                <>
                  <p>{row.name}</p>
                  {row.category !== 'documents' && <p className="card-caption mt-1">
                    {row.semester || 'Faculty-wide'}
                    {row.recordId && row.recordType !== 'RECONCILIATION_ISSUE'
                      ? ` · ${row.category === 'capacity' ? 'Staff' : 'Record'} ${row.recordId}` : ''}
                  </p>}
                </>,
                row.category === 'documents' ? <div className="space-y-2">
                  <p>No active document requirements.</p>
                  <StatusBadge tone="warning">Setup required</StatusBadge>
                </div> : <div className="space-y-2">
                  <p>{reason}</p>
                  {(row.urgency !== 'normal' || !isWaiting) && (
                    <StatusBadge tone={urgent ? 'danger' : row.urgency === 'due' ? 'warning' : 'neutral'}>
                      {badgeLabel}
                    </StatusBadge>
                  )}
                  {deadline && <p className="card-caption">Due {deadline}</p>}
                </div>,
                isWaiting ? <p>{waitingText === 'Not waiting' ? 'Waiting on others' : waitingText}</p> : <>
                  <p>{officeFollowUp ? 'For Office follow-up' : 'For Office review'}</p>
                  {officeFollowUp ? (
                    <p className="card-description mt-1">Waiting for {row.evaluatorName || 'the assigned evaluator'}</p>
                  ) : row.waitingOn && <p className="card-description mt-1">{waitingText}</p>}
                </>,
                row.programme,
                <PortalButton size="sm" onClick={()=>onOpen(officeAttentionRecordRoute(row))}>
                  {evaluation ? 'Review marks' : 'Open'}
                </PortalButton>,
              ],
            };
          })}/></div>
          <TablePagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={data.pageSize} noun="attention records" onPage={page=>change('page',String(page))} onPageSize={size=>change('size',String(size))}/>
        </>}
      </div>
    </OfficeToolSection>
  </div>;
}
