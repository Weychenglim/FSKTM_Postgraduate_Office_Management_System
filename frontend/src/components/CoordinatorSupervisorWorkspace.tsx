import { RequestStatusBadge } from './RequestStatusBadge';
import { OfficeMonitoringNotice, useOfficeMonitoring } from './OfficeMonitoringContext';
import {useStaffSupervisorBrowse} from './StaffSupervisorBrowseContext';
import React, { useEffect, useRef, useState } from 'react';
import { CoordinatorSupervisorApprovals } from './CoordinatorSupervisorApprovals';
import { RecordPage } from './RecordPage';
import { PageHeader, PortalButton } from './PortalPrimitives';
import { OfficeWorkspaceExport } from './OfficeWorkspaceExport';
import { SupervisionWorkbookExport } from './SupervisionWorkbookExport';
import { SupervisorWorkspaceNavigation } from './SupervisorWorkspaceNavigation';
import { AppointmentViewSwitch, RequestViewSwitch, WorkspaceRecordTable, WorkspaceSectionHeader } from './RequestWorkspacePrimitives';
import { useListState } from './ListState';
import { ProjectStageFilter, projectStageLabel } from './AttentionProjectStage';
import {rosterStageGroup} from '../utils/rosterStage';
import { EmptyState, LoadingState, ErrorState } from './StateViews';
import { requestStatusLabel } from '../utils/lecturerRequests';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { CoSupervisorAppointmentCard, supportingAppointmentMetadata } from './SupervisoryTeamManagement';
import { RequestMetadata } from './RequestDetailPrimitives';
import { CoordinatorDataTable, CoordinatorFiltersBar, CoordinatorPageFooter, useCoordinatorFilters, useCoordinatorPage } from './CoordinatorBrowsePrimitives';
import { getCoordinatorTeams, type CoordinatorRequestRow, type SupervisorGroup, type CoordinatorStudentRow, type CoordinatorAppointmentRow, type BrowseParams } from '../services/coordinatorWorkspaceApi';
import type { CoSupervisorAppointment } from '../types/coSupervision';

type Props = React.ComponentProps<typeof CoordinatorSupervisorApprovals>;
const identity = (name:string, id:string) => <><p>{name}</p><p className="card-caption mt-1">{id}</p></>;
const outcome = (value:string) => value.replaceAll('_',' ').toLowerCase().replace(/^./, c=>c.toUpperCase());
export function CoordinatorRequestTable({rows,history,onOpen}: {rows:CoordinatorRequestRow[];history:boolean;onOpen:(id:number,kind:'primary'|'supporting')=>void}) {
 return <WorkspaceRecordTable label="Appointment request records" history={history} candidateLabel="Proposed supervisor"
   dateLabel={history ? 'Outcome recorded' : 'Submitted'} rows={rows.map(row => ({
     key: row.key, studentName: row.studentName, matricNo: row.matricNo,
     kind: row.kind === 'primary' ? 'Primary supervisor' : 'Supporting supervisor',
     candidateName: row.candidateName, submittedAt: row.submittedAt, outcomeRecordedAt: row.decidedAt ?? null,
     status: requestStatusLabel(row.status, row.canDecide), workflowStatus: row.status, waitingDays: row.waitingDays,
     actionLabel: row.canDecide ? 'Review request' : 'View request', onOpen: () => onOpen(row.id, row.kind),
   }))} />;
}
export function CoordinatorSupervisorTable({rows,onOpen}: {rows:SupervisorGroup[];onOpen:(row:SupervisorGroup)=>void}) {
 return <CoordinatorDataTable label="Supervisors and their students" columns={['Supervisor','Primary students','Supporting students','Action']} rows={rows.map(row=>({key:row.id,cells:[identity(row.name,row.staffNo),row.primaryCount,row.supportingCount,<PortalButton size="sm" onClick={()=>onOpen(row)}>View students</PortalButton>]}))} />;
}
export function CoordinatorAppointmentHistoryTable({rows,onOpen}: {rows:CoordinatorAppointmentRow[];onOpen:(row:CoordinatorAppointmentRow)=>void}) {
 return <CoordinatorDataTable label="Past appointments" columns={['Student','Supervisor','Role','Started','Ended','Outcome','Action']} rows={rows.map(row=>({key:row.key,cells:[identity(row.studentName,row.matricNo),row.supervisorName,row.kind==='primary'?'Primary supervisor':'Supporting supervisor',formatMalaysiaDate(row.appointmentDate),row.endedAt?formatMalaysiaDate(row.endedAt):'Not recorded',<RequestStatusBadge status={row.outcome} label={outcome(row.outcome)}/>,<PortalButton size="sm" onClick={()=>onOpen(row)}>View appointment</PortalButton>]}))} />;
}
function PageState({loading,error,reload,empty,filtered=false,emptyMessage="No matching records."}: {loading:boolean;error:string|null;reload:()=>void;empty:boolean;filtered?:boolean;emptyMessage?:string}) {
 return loading ? <LoadingState message="Loading records…" /> : error ? <ErrorState message={error} onRetry={reload} /> : empty ? <EmptyState announce title={emptyMessage} description={filtered ? 'Change or clear the filters to see more results.' : undefined} /> : null;
}
export function CoordinatorRequestsBrowse({refreshVersion,onOpen}: {refreshVersion:number;onOpen:(id:number,kind:'primary'|'supporting')=>void}) {
 const {office,scopeKey,api}=useStaffSupervisorBrowse();
 const monitoring = useOfficeMonitoring();
 const pendingSupervisors = office && monitoring?.view === 'supervisor-pending';
 const [view,setView]=useListState<'requests'|'history'>(`${scopeKey}-supervisor`,'view','requests');const f=useCoordinatorFilters(`${scopeKey}-supervisor`,view==='history'?'newest':'waiting',{},true);
 const result=useCoordinatorPage(api.requests,{...f.params,view:pendingSupervisors?'requests':view,focus:office?"all":"decision",monitor:pendingSupervisors?'supervisor-pending':undefined},refreshVersion);
 const history=!pendingSupervisors&&view==='history';
 const hasFilters = f.q.trim() || f.programme || f.semester || f.type !== 'all' || f.status || f.from;
 const emptyMessage = hasFilters ? 'No requests match your filters.'
  : history ? 'No final request outcomes yet.'
  : pendingSupervisors ? 'No requests are awaiting Supervisor review.'
  : office ? 'No ongoing appointment requests.' : 'No appointment requests are awaiting your decision.';
 return <section className="appointment-workspace-card rounded-2xl border border-slate-200 bg-white"><OfficeMonitoringNotice/><WorkspaceSectionHeader title="Appointment requests" actions={<>{!pendingSupervisors&&<RequestViewSwitch view={view} reviewCount={result.data?.reviewCount??0} onChange={value=>{setView(value);f.setSort(value==='history'?'newest':'waiting');f.setStatus('');f.setFrom('');f.setTo('');f.setPage(1);}} />}</>} />
 <CoordinatorFiltersBar filters={f} facets={result.data?.facets} includeEndDate={false} requests history={history} typeOptions={[["all","All types"],["primary","Primary supervisor"],["supporting","Supporting supervisor"]]} actions={office?<OfficeWorkspaceExport filename={`supervisor_requests_${view}.xlsx`} loader={api.requests} params={{...f.params,view:pendingSupervisors?'requests':view,focus:'all',monitor:pendingSupervisors?'supervisor-pending':undefined}} disabled={result.loading||!!result.error} columns={[
 {header:'Student',value:row=>row.studentName},{header:'Matric number',value:row=>row.matricNo},{header:'Programme',value:row=>row.programme},{header:'Request type',value:row=>row.kind},{header:'Proposed supervisor',value:row=>row.candidateName},{header:'Submitted',value:row=>row.submittedAt},{header:'Outcome recorded',value:row=>row.decidedAt},{header:'Current stage',value:row=>requestStatusLabel(row.status)},{header:'Waiting days',value:row=>row.waitingDays},
 ]}/>:null} />
 <PageState {...result} empty={!result.data?.results.length} filtered={!!hasFilters} emptyMessage={emptyMessage} />
 {!result.loading&&!result.error&&result.data?.results.length ? <CoordinatorRequestTable rows={result.data.results} history={history} onOpen={onOpen}/>:null}
 {!result.loading&&!result.error?<CoordinatorPageFooter data={result.data} filters={f} noun="requests"/>:null}</section>;
}
const supervisorLoader = (params:BrowseParams)=>getCoordinatorTeams<SupervisorGroup>(params);
const studentLoader = (params:BrowseParams)=>getCoordinatorTeams<CoordinatorStudentRow>(params);
export function CoordinatorTeamViewSwitch({view,onChange,focusRequest}: {view:'requests'|'history';onChange:(value:'requests'|'history')=>void;focusRequest?:React.RefObject<boolean>}) {
 return <AppointmentViewSwitch focusRequest={focusRequest} label="Supervision views" view={view==='history'?'past':'current'} currentLabel="Current" pastLabel="Past" onChange={value=>onChange(value==='past'?'history':'requests')}/>;
}
export function CoordinatorTeamsToolbar({view,onChange,focusRequest}: {view:'requests'|'history';onChange:(value:'requests'|'history')=>void;focusRequest?:React.RefObject<boolean>}) {
 return <div className="flex items-center"><CoordinatorTeamViewSwitch focusRequest={focusRequest} view={view} onChange={onChange}/></div>;
}
export function CoordinatorStudentBrowse({group,source,refreshVersion,onOpen}: {group?:SupervisorGroup;source?:BrowseParams;refreshVersion:number;onOpen:(matric:string)=>void}) {
 const {scopeKey,api,role}=useStaffSupervisorBrowse();
 const scope=group?`${scopeKey}-students:${group.id}:${source?.q??''}:${source?.programme??''}:${source?.semester??''}:${source?.projectStage??''}`:`${scopeKey}-team-students`;
 const f=useCoordinatorFilters(scope,'name',source);
 const [savedStage,setProjectStage]=useListState(scope,'projectStage',String(source?.projectStage??''));
 const projectStage=rosterStageGroup(savedStage);
 const params={...f.params,projectStage,sort:'name',supervisor:group?.id};
 const result=useCoordinatorPage(api.students,{...params,view:'students'},refreshVersion);
 const hasFilters = Boolean(f.q.trim() || f.programme || f.semester || projectStage);
 return <section className="appointment-workspace-card rounded-2xl border border-slate-200 bg-white"><WorkspaceSectionHeader title={group?'Students under supervision':'Current teams'} />
 <CoordinatorFiltersBar filters={{...f,sort:'name',reset:()=>{f.reset();setProjectStage('');}}} extraFilters={<ProjectStageFilter includeOtherStates="grouped" value={projectStage} onChange={f.change(setProjectStage)} semester={result.data?.projectSemester}/>} facets={result.data?.facets} includeStatusAndDates={false} searchLabel="Find a student or supervisor" sortOptions={[["name","Student name"]]} actions={<SupervisionWorkbookExport role={role} params={params} lecturer={!!group} disabled={result.loading||!!result.error}/>} />
 <PageState {...result} empty={!result.data?.results.length} filtered={hasFilters} emptyMessage={hasFilters ? 'No students match your filters.' : 'No current students under supervision.'}/>
 {!result.loading&&!result.error&&result.data?.results.length?<CoordinatorDataTable label="Current supervisory teams" columns={['Student','Programme','Project stage',group?'Relationship':'Primary supervisor','Action']} rows={result.data.results.map(row=>({key:row.id,cells:[identity(row.studentName,row.matricNo),row.programme,projectStageLabel(row.projectStage),group?row.relationship:row.primarySupervisor?.name??'Not appointed',<PortalButton size="sm" onClick={()=>onOpen(row.matricNo)}>View supervision</PortalButton>]}))}/>:null}
 {!result.loading&&!result.error?<CoordinatorPageFooter data={result.data} filters={f} noun="students"/>:null}</section>;
}
export function CoordinatorSupervisorBrowse({refreshVersion,onOpen,viewActions}: {viewActions?:React.ReactNode;refreshVersion:number;onOpen:(group:SupervisorGroup,source:BrowseParams)=>void}) {
 const {scopeKey,api,role}=useStaffSupervisorBrowse();
 const scope=`${scopeKey}-team-supervisors`;
 const f=useCoordinatorFilters(scope,'name');
 const [savedStage,setProjectStage]=useListState(scope,'projectStage','');
 const projectStage=rosterStageGroup(savedStage);
 const params={...f.params,projectStage};
 const result=useCoordinatorPage(api.supervisors,{...params,view:'supervisors'},refreshVersion);
 const hasFilters = Boolean(f.q.trim() || f.programme || f.semester || projectStage);
 return <section className="appointment-workspace-card rounded-2xl border border-slate-200 bg-white"><WorkspaceSectionHeader title="Current teams" actions={viewActions}/>
 <CoordinatorFiltersBar filters={{...f,reset:()=>{f.reset();setProjectStage('');}}} extraFilters={<ProjectStageFilter includeOtherStates="grouped" value={projectStage} onChange={f.change(setProjectStage)} semester={result.data?.projectSemester}/>} facets={result.data?.facets} includeStatusAndDates={false} searchLabel="Find a student or supervisor" sortOptions={[["name","Supervisor name"],["primary","Most primary students"],["supporting","Most supporting students"]]} actions={<SupervisionWorkbookExport role={role} params={params} disabled={result.loading||!!result.error}/>} />
 <PageState {...result} empty={!result.data?.results.length} filtered={hasFilters} emptyMessage={hasFilters ? 'No supervisory teams match your filters.' : 'No current supervisory teams.'}/>
 {!result.loading&&!result.error&&result.data?.results.length?<CoordinatorSupervisorTable rows={result.data.results} onOpen={group=>onOpen(group,params)}/>:null}
 {!result.loading&&!result.error?<CoordinatorPageFooter data={result.data} filters={f} noun="supervisors"/>:null}</section>;
}
export function CoordinatorAppointmentHistory({refreshVersion,onOpen,viewActions}: {viewActions?:React.ReactNode;refreshVersion:number;onOpen:(row:CoordinatorAppointmentRow)=>void}) {
 const {scopeKey,api,office}=useStaffSupervisorBrowse();
 const f=useCoordinatorFilters(`${scopeKey}-appointment-history`,'newest',{},true);const result=useCoordinatorPage(api.appointments,{...f.params,status:'',view:'history'},refreshVersion);
 const hasFilters = Boolean(f.q.trim() || f.programme || f.semester || f.type !== 'all' || f.from);
 return <section className="appointment-workspace-card rounded-2xl border border-slate-200 bg-white"><WorkspaceSectionHeader title="Past appointments" actions={viewActions}/>
 <CoordinatorFiltersBar filters={{...f,status:''}} facets={result.data?.facets} includeEndDate={false} showStatus={false} history dateLabel="Ended" typeLabel="Supervisor role" searchLabel="Find an appointment" typeOptions={[["all","All roles"],["primary","Primary supervisor"],["supporting","Supporting supervisor"]]} sortOptions={[["newest","Recently ended"],["oldest","Oldest endings first"]]} actions={office?<OfficeWorkspaceExport filename="supervisor_past_appointments.xlsx" loader={api.appointments} params={{...f.params,status:'',view:'history'}} disabled={result.loading||!!result.error} columns={[
 {header:'Student',value:row=>row.studentName},{header:'Matric number',value:row=>row.matricNo},{header:'Supervisor',value:row=>row.supervisorName},{header:'Role',value:row=>row.kind},{header:'Started',value:row=>row.appointmentDate},{header:'Ended',value:row=>row.endedAt},{header:'Outcome',value:row=>row.outcome},{header:'Application ID',value:row=>row.applicationId},
 ]}/>:undefined} />
 <PageState {...result} empty={!result.data?.results.length} filtered={hasFilters} emptyMessage={hasFilters ? 'No past appointments match your filters.' : 'No past supervisor appointments.'}/>
 {!result.loading&&!result.error&&result.data?.results.length?<CoordinatorAppointmentHistoryTable rows={result.data.results} onOpen={onOpen}/>:null}
 {!result.loading&&!result.error?<CoordinatorPageFooter data={result.data} filters={f} noun="appointments"/>:null}</section>;
}
export function SupportingAppointmentRecord({id,onBack}: {id:number;onBack:()=>void}) {
 const {api}=useStaffSupervisorBrowse();
 const [record,setRecord]=useState<CoSupervisorAppointment|null>(null),[error,setError]=useState<string|null>(null);
 useEffect(()=>{let active=true;setRecord(null);setError(null);api.supportingAppointment(id).then(row=>{if(active)setRecord(row);}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Appointment could not be loaded.');});return()=>{active=false;};},[id,api]);
 const selected = record?.id === id && !error ? record : null;
 return <RecordPage pageKey={`coordinator-supporting-appointment:${id}`} title="Supporting supervisor appointment" metadata={selected?<RequestMetadata {...supportingAppointmentMetadata(selected)}/>:undefined} backLabel="Back to Past appointments" onBack={onBack}>{error?<p role="alert" className="card-description">{error}</p>:selected?<CoSupervisorAppointmentCard detail appointment={{...selected,canEnd:false}} busy={false} canReplace={false} onEnd={()=>{}} onReplace={()=>{}}/>:<LoadingState message="Loading appointment…"/>}</RecordPage>;
}

export function CoordinatorSupervisorWorkspace(props:Props) {
 const focusRequest=useRef(false);
 const [supportingAppointment,setSupportingAppointment]=useState<number|null>(null);
 const [teamView,setTeamView]=useListState<'requests'|'history'>('coordinator-supervision','view','requests');
 const [selectedGroup,setSelectedGroup]=useListState<{group:SupervisorGroup;source:BrowseParams}|null>('coordinator-supervision','supervisor',null);
 const version=props.refreshVersion??0;
 if(props.initialApplicationId||props.initialSupportingId||props.routeTeamStudentId)return <CoordinatorSupervisorApprovals {...props}/>;
 if(supportingAppointment!==null)return <SupportingAppointmentRecord id={supportingAppointment} onBack={()=>setSupportingAppointment(null)}/>;
 if(props.workspaceView==='teams'&&selectedGroup&&teamView==='requests')return <RecordPage pageKey={`coordinator-supervisor-students:${selectedGroup.group.id}`} title={selectedGroup.group.name} subtitle="Students under supervision in your managed programmes" backLabel="Back to Supervisory teams" onBack={()=>setSelectedGroup(null)}><CoordinatorStudentBrowse key={`${selectedGroup.group.id}:${selectedGroup.source.q}:${selectedGroup.source.programme}:${selectedGroup.source.semester}:${selectedGroup.source.projectStage??''}`} group={selectedGroup.group} source={selectedGroup.source} refreshVersion={version} onOpen={id=>props.onNavigateToTeam?.(id)}/></RecordPage>;
 return <div className="space-y-6 text-left font-sans"><PageHeader title="Supervisor Appointments" subtitle="Review appointment requests and manage supervision in your programmes."/><SupervisorWorkspaceNavigation role="Programme Coordinator"/>
 {props.workspaceView==='teams'?<>{teamView==='history'?<CoordinatorAppointmentHistory viewActions={<CoordinatorTeamsToolbar focusRequest={focusRequest} view={teamView} onChange={setTeamView}/>} refreshVersion={version} onOpen={row=>row.kind==='primary'&&row.applicationId?props.onNavigateToApplication?.(String(row.applicationId)):setSupportingAppointment(row.id)}/>:<CoordinatorSupervisorBrowse viewActions={<CoordinatorTeamsToolbar focusRequest={focusRequest} view={teamView} onChange={setTeamView}/>} refreshVersion={version} onOpen={(group,source)=>setSelectedGroup({group,source})}/>}</>:<CoordinatorRequestsBrowse refreshVersion={version} onOpen={(id,kind)=>kind==='primary'?props.onNavigateToApplication?.(String(id)):props.onNavigateToSupportingRequest?.(String(id))}/>}
 </div>;
}
