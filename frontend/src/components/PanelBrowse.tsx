import { EmptyState } from './StateViews';
import { DateField } from './DateFields';
import { PortalSelect } from './PortalSelect';
import { OfficeMonitoringNotice, useOfficeMonitoring } from './OfficeMonitoringContext';
import React from 'react';
import {CoordinatorDataTable} from './CoordinatorBrowsePrimitives';
import {AppointmentViewSwitch,WorkspaceSectionHeader,TablePagination,RequestFilters,RequestViewSwitch,WorkspaceFilterCard,WorkspaceRecordTable,workspacePageSize, type RequestListView} from './RequestWorkspacePrimitives';
import {PortalButton,StatusBadge} from './PortalPrimitives';
import {panelBrowseRecordKey,panelRequestPending,panelStatusLabel,panelStatusTone,panelRecordedDate,type PanelPresentation} from '../utils/panelPresentation';
import {formatRequestDisplayDate} from './ApprovalProcess';
import {useExcelExport} from '../utils/useExcelExport';
import {Download} from 'lucide-react';
import {ProjectStageFilter, projectStageLabel} from './AttentionProjectStage';
import {orderApprovalEvents} from '../utils/approvalProcess';
import {toMalaysiaDateTimeLocalValue} from '../utils/malaysiaDateTime';
import {clearPanelListFilters, panelListPage, usePanelListSearch} from '../utils/panelListSearch';

function panelOutcomeRecordedAt(record: PanelPresentation) {
  const event = orderApprovalEvents(record.workflow ?? []).reverse().find(
    item => item.newStatus === record.status && item.previousStatus !== item.newStatus,
  );
  const recorded = record.status === 'APPROVED' || record.status === 'REJECTED_BY_COORDINATOR'
    ? record.coordinatorDecisionAt : record.status === 'REJECTED_BY_PANEL'
      ? record.panelDecisionAt : record.status.startsWith('CANCELLED_') ? record.cancelledAt : undefined;
  return panelRecordedDate(event?.createdAt) ?? panelRecordedDate(recorded);
}

const panelRequestType = (row: PanelPresentation) => row.replacesAppointmentId != null ? 'replacement' : 'nomination';
const panelRequestTypes = {nomination:'Panel nomination',replacement:'Panel replacement'};
const defaultPanelSort = (appointments: boolean, view: RequestListView) =>
  view === 'history' ? 'newest' : appointments ? 'name' : 'waiting';

type Filters={view?:string;q?:string;programme?:string;semester?:string;status?:string;type?:string;projectStage?:string;from?:string;to?:string;sort?:string;appointments?:boolean;outcomeDates?:boolean;requestViewForRecord?:(record:PanelPresentation)=>RequestListView};
export function filterPanelBrowse(records:PanelPresentation[],f:Filters):PanelPresentation[]{
  const current=f.view!=='history';
  const recordedDate = (row: PanelPresentation) => {
    if (f.appointments) return panelRecordedDate(current ? row.appointmentDate || row.coordinatorDecisionAt : row.appointmentLifecycle?.endedAt);
    return f.outcomeDates ? panelOutcomeRecordedAt(row) : panelRecordedDate(row.submittedAt || row.submittedDate);
  };
  const compareDates = (a:string|undefined,b:string|undefined) => {
    const time = (value:string|undefined) => Date.parse(value && value.length === 10 ? `${value}T00:00:00+08:00` : value ?? '');
    const first=time(a),second=time(b);
    if (!Number.isFinite(first)) return Number.isFinite(second) ? 1 : 0;
    if (!Number.isFinite(second)) return -1;
    return f.sort==='oldest' ? first-second : second-first;
  };
  return records.filter(r=>{
    if(f.appointments?(!r.appointmentLifecycle||(r.appointmentLifecycle.status==='ACTIVE')!==current):(f.requestViewForRecord?f.requestViewForRecord(r)!==(current?'requests':'history'):panelRequestPending(r.status)!==current))return false;
    if (f.type && f.type !== panelRequestType(r)) return false;
    const recorded = f.from || f.to ? recordedDate(r) : undefined;
    const date = recorded?.includes('T') ? toMalaysiaDateTimeLocalValue(recorded).slice(0,10) : recorded ?? '';
    return (!f.projectStage || r.projectStage === f.projectStage) && (!f.q||[r.id,r.studentName,r.studentId,r.supervisorName,r.recommendedMember,r.recommendedMemberId,r.proposedTopic].join(' ').toLowerCase().includes(f.q.trim().toLowerCase()))&&(!f.programme||r.programme===f.programme)&&(!f.semester||r.semester===f.semester)&&(!f.status||(f.appointments?r.appointmentLifecycle?.status:r.status)===f.status)&&(!f.from||!!date&&date>=f.from)&&(!f.to||!!date&&date<=f.to);
  }).sort((a,b)=>f.sort==='name'?a.studentName.localeCompare(b.studentName):f.sort==='waiting'?(b.waitingDays??-1)-(a.waitingDays??-1):compareDates(recordedDate(a),recordedDate(b)));
}
function date(value?:string|null){return formatRequestDisplayDate(panelRecordedDate(value));}
export function PanelBrowse({scope,title,records,onOpen,canReview,appointments=false,initialHistory=false,exportable=false,embedded=false,view:controlledView,requestViewForRecord}:{scope:string;title:string;records:PanelPresentation[];onOpen:(row:PanelPresentation, view:RequestListView)=>void;canReview?:(row:PanelPresentation)=>boolean;appointments?:boolean;initialHistory?:boolean;exportable?:boolean;embedded?:boolean;view?:RequestListView;requestViewForRecord?:(record:PanelPresentation)=>RequestListView}) {
  const excel = useExcelExport();
  const monitoring = useOfficeMonitoring();
  const pendingApprovals = monitoring?.view === 'panel-pending';
  if (pendingApprovals) records = records.filter(record => record.status === 'PENDING_COORDINATOR');
  const prefix = appointments ? 'panelStudent' : scope === 'supervisor-nominations' || scope === 'submitted-recommendations' ? 'nomination' : '';
  const {fields, update} = usePanelListSearch(prefix);
  const {q, programme, semester, status, from, sort, projectStage, type} = fields;
  const view = pendingApprovals ? 'requests' : controlledView ?? (fields.view === 'history' || fields.view === 'requests' ? fields.view : initialHistory ? 'history' : 'requests');
  const staffRequests = scope === 'office-requests' || scope === 'coordinator-requests';
  const lecturerRequests = !appointments && !!requestViewForRecord;
  const sharedRequests = !appointments && (staffRequests || lecturerRequests);
  const outcomeDates = staffRequests && view === 'history';
  const defaultSort = defaultPanelSort(appointments, view);
  const page = panelListPage(fields.page);
  const size = workspacePageSize(fields.size);
  const showProjectStage=appointments && view==='requests';
  const base=appointments?records.filter(r=>!!r.appointmentLifecycle):records.filter(r=>r.status!=='NOT_SUBMITTED');
  const facet=filterPanelBrowse(base,{view,appointments,requestViewForRecord});
  const change = (key: keyof typeof fields) => (value: string) => update({[key]: value, page: null});
  const options=(field:'programme'|'semester')=>[...new Set(facet.map(r=>r[field]??'').filter(Boolean))].sort();
  const statuses=[...new Set(facet.map(r=>appointments?r.appointmentLifecycle!.status:r.status))];
  const effectiveStatus=!(appointments&&view==='requests')&&statuses.some(value=>value===status)?status:'';
  const projectSemester=showProjectStage ? facet.find(row=>row.projectSemester)?.projectSemester : null;
  const activeStage=projectSemester ? projectStage : '';
  const effectiveProgramme = showProjectStage || lecturerRequests ? '' : programme;
  const effectiveSemester = showProjectStage ? '' : semester;
  const effectiveFrom = showProjectStage ? '' : from;
  const effectiveType = lecturerRequests ? type : '';
  const pastAppointments = appointments && view === 'history';
  const sortOptions = pastAppointments ? [['newest','Recently ended'],['oldest','Oldest endings first']]
    : [...(view==='requests'?[['waiting','Longest waiting at this stage']]:[]),
       ['newest',outcomeDates?'Recently recorded':'Newest first'],['oldest','Oldest first']];
  const effectiveSort = !lecturerRequests && !showProjectStage && sortOptions.some(([value])=>value===sort) ? sort : defaultSort;
  const hasFilters = q.trim() || effectiveProgramme || effectiveSemester || effectiveStatus || activeStage || effectiveFrom || effectiveType;
  const officeEmptyMessage = hasFilters ? 'No requests match your filters.'
    : pendingApprovals ? 'No Panel recommendations are awaiting Coordinator approval.'
    : view === 'history' ? 'No final request outcomes yet.' : 'No ongoing appointment requests.';
  const filtered=filterPanelBrowse(base,{view,q,programme:effectiveProgramme,semester:effectiveSemester,status:effectiveStatus,type:effectiveType,projectStage:activeStage,from:effectiveFrom,sort:effectiveSort,appointments,outcomeDates,requestViewForRecord}).sort((a,b)=>!appointments&&view==='requests'&&effectiveSort==='waiting'?Number(!!canReview?.(b))-Number(!!canReview?.(a)):0);
  const pageCount=Math.max(1,Math.ceil(filtered.length/size)),safePage=Math.min(page,pageCount);
  const reset = () => update(clearPanelListFilters);
  const changeView = (value: RequestListView) => {
    if (value === view) return;
    const validStatus = filterPanelBrowse(base, {view: value, requestViewForRecord}).some(row => row.status === status);
    const changes = !sharedRequests ? clearPanelListFilters
      : {page: null, sort: '', ...(staffRequests ? {status: '', from: '', to: ''} : validStatus ? {} : {status: ''})};
    update({...changes, view: value}, false);
  };
  const dateLabel = pastAppointments ? 'Ended' : outcomeDates ? 'Outcome' : 'Submitted';
  const statusFilter=!(appointments&&view==='requests')?<label className="form-label">Status<PortalSelect className="form-control form-control-sm mt-1" value={effectiveStatus} onChange={e=>change('status')(e.target.value)}><option value="">All statuses</option>{statuses.map(v=><option value={v} key={v}>{panelStatusLabel(v)}</option>)}</PortalSelect></label>:null;
  const secondaryFilters=<>
    {!lecturerRequests && <label className="form-label min-w-0">Programme<PortalSelect className="form-control form-control-sm mt-1" value={programme} onChange={e=>change('programme')(e.target.value)}><option value="">All programmes</option>{options('programme').map(v=><option key={v}>{v}</option>)}</PortalSelect></label>}
    <label className="form-label min-w-0">Semester<PortalSelect semesterMenu className="form-control form-control-sm mt-1" value={semester} onChange={e=>change('semester')(e.target.value)}><option value="">All semesters</option>{options('semester').map(v=><option key={v}>{v}</option>)}</PortalSelect></label>
    {lecturerRequests && <label className="form-label min-w-0">Request type<PortalSelect className="form-control form-control-sm mt-1" value={type} onChange={e=>change('type')(e.target.value)}><option value="">All types</option>{Object.entries(panelRequestTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}</PortalSelect></label>}
    {statusFilter}
    <label className="form-label min-w-0">{dateLabel} on or after<DateField aria-label={`${dateLabel} on or after`} clearable size="sm" className="mt-1" value={from} onChange={value =>change('from')(value)}/></label>
    {!lecturerRequests && <label className="form-label min-w-0">Sort by<PortalSelect className="form-control form-control-sm mt-1" value={effectiveSort} onChange={e=>change('sort')(e.target.value)}>{sortOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</PortalSelect></label>}
  </>;
  const finalHistory = !appointments && view === 'history';
  const statusColumn = appointments ? 'Appointment status' : finalHistory ? 'Outcome' : 'Current stage';
  const columns=['Student','Programme',...(showProjectStage?['Project stage']:[]),'Panel member',statusColumn,...(!finalHistory?[appointments?'Started on':'Waiting at this stage']:[]),...(appointments&&view==='history'?['Ended on','Outcome']:[]),'Action'];
  const pageRows = filtered.slice((safePage-1)*size,safePage*size);
  const exportRows=()=>excel.download('panel_appointment_records.xlsx',filtered,[{header:'Student ID',value:r=>r.studentId},{header:'Student Name',value:r=>r.studentName},{header:'Programme',value:r=>r.programme},...(showProjectStage?[{header:'Project stage',value:(r:PanelPresentation)=>projectStageLabel(r.projectStage)},{header:'Project semester',value:(r:PanelPresentation)=>r.projectSemester??''}]:[]),{header:'Semester',value:r=>r.semester??''},{header:'Supervisor',value:r=>r.supervisorName??''},{header:'Panel Member',value:r=>r.recommendedMember},{header:'Status',value:r=>panelStatusLabel(appointments?r.appointmentLifecycle!.status:r.status)},{header:'Submitted',value:r=>date(r.submittedAt||r.submittedDate)},{header:'Waiting at this stage',value:r=>panelRequestPending(r.status)?r.waitingDays??'Not recorded':'Final outcome recorded'}]);
  return <section data-panel-browse className={embedded ? "space-y-5 [&_td]:[overflow-wrap:anywhere]" : "appointment-workspace-card rounded-2xl border border-slate-200 bg-white shadow-sm [&_td]:[overflow-wrap:anywhere]"}><OfficeMonitoringNotice/>
    <WorkspaceSectionHeader title={embedded ? undefined : title} actions={<>{appointments?<AppointmentViewSwitch view={view==='history'?'past':'current'} onChange={value=>changeView(value==='past'?'history':'requests')} currentLabel="Current" pastLabel="Past"/>:pendingApprovals?null:<RequestViewSwitch view={view} reviewCount={canReview?base.filter(canReview).length:0} onChange={changeView}/>}</>}/>
    {showProjectStage ? <RequestFilters search={q} onSearch={change('q')} onReset={reset} searchLabel="Find a student" searchPlaceholder="Student name, matric number, programme or research title">
      <ProjectStageFilter className="w-full sm:w-48" includeOtherStates value={activeStage} onChange={change('projectStage')} semester={projectSemester}/>
    </RequestFilters> : <WorkspaceFilterCard onReset={reset} actions={exportable?<PortalButton variant="secondary" size="sm" icon={Download} title="Download all matching records across every page as Excel" aria-description="Includes all filtered records across every page" disabled={!filtered.length||excel.busy} isLoading={excel.busy} onClick={()=>void exportRows()}>Export Excel</PortalButton>:null}>
      <label className="form-label min-w-0">{appointments?'Find an appointment':'Find a request'}<input className="form-control form-control-sm mt-1" type="search" value={q} onChange={e=>change('q')(e.target.value)} placeholder={lecturerRequests ? 'Student name, matric number or request' : 'Student, matric number, Panel or supervisor'}/></label>
      {secondaryFilters}
    </WorkspaceFilterCard>}
    {excel.error?<p role="alert" className="card-description text-rose-700">{excel.error}</p>:null}
    {filtered.length ? sharedRequests ? <WorkspaceRecordTable history={finalHistory} label={title}
      dateLabel={outcomeDates ? 'Outcome recorded' : 'Submitted'} candidateLabel={staffRequests ? 'Panel member' : undefined}
      rows={pageRows.map(row => {
        const actionLabel = !finalHistory && canReview?.(row) ? 'Review request' : 'View request';
        return {
          key: panelBrowseRecordKey(row, 'requests'), studentName: row.studentName, matricNo: row.studentId,
          kind: panelRequestTypes[panelRequestType(row)],
          candidateName: row.recommendedMember, submittedAt: panelRecordedDate(row.submittedAt || row.submittedDate),
          outcomeRecordedAt: outcomeDates ? panelOutcomeRecordedAt(row) ?? null : undefined,
          status: panelStatusLabel(row.status), workflowStatus: row.status, waitingDays: row.waitingDays,
          actionLabel, actionAriaLabel: `${actionLabel} for ${row.studentName}`, onOpen: () => onOpen(row, view),
        };
      })}/> : <CoordinatorDataTable label={title} columns={columns} rows={pageRows.map((row,index) => {
      const workflowStatus = appointments ? row.appointmentLifecycle!.status : row.status;
      const status = <StatusBadge tone={panelStatusTone(workflowStatus)}>{panelStatusLabel(workflowStatus)}</StatusBadge>;
      const waiting = panelRequestPending(row.status)
        ? row.waitingDays == null ? 'Waiting time unavailable' : `${row.waitingDays} calendar ${row.waitingDays === 1 ? 'day' : 'days'}`
        : panelStatusLabel(row.status);
      const reviewable = canReview?.(row);
      const action = appointments ? 'View appointment' : reviewable ? 'Review request' : 'View request';
      return {key:`${row.appointmentLifecycle?.appointmentId??row.id??row.studentId}-${index}`, cells:[
        <><p>{row.studentName}</p><p className="card-caption mt-1">{row.studentId}</p></>,
        row.programme || 'Not recorded',
        ...(showProjectStage ? [projectStageLabel(row.projectStage)] : []),
        row.recommendedMember || 'Not recorded',
        status,
        ...(!finalHistory ? [appointments ? date(row.appointmentDate || row.coordinatorDecisionAt) : waiting] : []),
        ...(appointments && view === 'history' ? [date(row.appointmentLifecycle?.endedAt), panelStatusLabel(row.appointmentLifecycle?.endOutcome || row.appointmentLifecycle!.status)] : []),
        <div className="flex justify-end"><PortalButton size="sm" data-panel-record-action className="min-h-11 whitespace-nowrap"
          aria-label={`${action} for ${row.studentName}`} variant={reviewable ? 'primary' : 'secondary'} onClick={() => onOpen(row, view)}>{action}</PortalButton></div>,
      ]};
    })}/> : <EmptyState announce title={scope === 'office-requests' ? officeEmptyMessage : hasFilters?`No ${appointments?'appointments':'requests'} match your filters.`:appointments?view==='history'?'No past appointments.':'No current appointments.':view==='history'?requestViewForRecord?'No reviewed or cancelled requests yet.':'No final request outcomes yet.':'No ongoing appointment requests.'} description={hasFilters ? 'Change or clear the filters to see more results.' : undefined} />}
    <TablePagination page={safePage} pageCount={pageCount} total={filtered.length} pageSize={size} noun={appointments?'appointments':'requests'} onPage={value => update({page: value === 1 ? null : value})} onPageSize={value => update({size: value, page: null})}/>
  </section>;
}
