import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { TablePagination, useTablePage } from './RequestWorkspacePrimitives';
import { DateField, DateTimeField } from './DateFields';
import {CalendarClock,CalendarX,Info,Settings2} from 'lucide-react';
import {AlertMessage} from './AlertMessage';
import {SubmissionScheduleField} from './SubmissionScheduleField';
import {TimelineEventPicker} from './TimelineEventPicker';
import {EventDateImport} from './EventDateImport';
import {extensionImpact} from '../utils/linkedWindowDates';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Link} from 'react-router';
import {APP_ROUTES} from '../constants/routes';
import type {EvaluationPeriodOption, EvaluationPreviewTask} from '../types/marks';
import type {SemesterTimelineEntry} from '../types/timeline';
import type {AcademicSemesterEffectiveStatus,AcademicSemesterLifecycle} from '../types/academicSemester';
import type {OperationalActivity, OperationalExceptionCandidate, OperationalPeriod, OperationalPeriodsResponse,OperationalHistoryEvent} from '../types/operationalPeriods';
import {createOperationalPeriod,updateOperationalPeriod,transitionOperationalPeriod,getOperationalPeriods,publishOperationalPeriod,setOperationalEnforcement,getOperationalExceptionCandidates,revokeOperationalException} from '../services/operationalPeriodsApi';
import {getEvaluationPeriod,getEvaluationPeriods,getEvaluationPreviewTasks,getMarksProgrammeOptions} from '../services/marksApi';
import {revokeCompletionWindow} from '../services/marksCompletionApi';
import {formatMalaysiaDateTime,formatMalaysiaDateTimeCompact,formatMalaysiaDate,malaysiaDeadline,toMalaysiaDateTimeLocalValue} from '../utils/malaysiaDateTime';
import {submitDeadlineExtension,type DeadlineExtensionTarget} from '../utils/operationalDeadlineExtension';
import {completeDecision,createDecisionSubmission,decisionFailure,savedDecisionFeedback} from '../utils/decisionSubmission';
import {canEditTimelineSemester,canOfferMarksExtension,defaultMarksExtensionScope,getOperationalProgrammeOptions} from '../utils/operationalPeriodAccess';
import {PortalButton,PortalCard,StatusBadge} from './PortalPrimitives';
import {CoordinatorDataTable} from './CoordinatorBrowsePrimitives';
import {PeriodActivityOverview} from './PeriodActivityOverview';
import {PeriodCalendarConnection,type PeriodCalendarStatus} from './PeriodCalendarConnection';
import {marksConfigurationRoute,programmeWindowCoverage} from '../utils/periodPresentation';
import {PortalSelect} from './PortalSelect';
import {DecisionDialog} from './DecisionDialog';
import {DraftNavigationGuard} from './DraftNavigationGuard';
import {RecordPage} from './RecordPage';
import {SubmissionWindowDialog} from './SubmissionWindowDialog';
import {DecisionFeedbackProvider,useDecisionFeedback} from './DecisionFeedback';
import {parsePeriodAnchor} from './officePeriodHelpers';
import {SupervisorRequestDisclosure} from './SupervisorRequestFields';
import {PeriodExtensions} from './PeriodExtensions';
import {WindowScheduleStatus} from './WindowScheduleStatus';

/** Show shared schedules once, while keeping every programme and coverage gap visible. */
export function ProgrammeCoverageReview({coverage}:{coverage:ReturnType<typeof programmeWindowCoverage>}) {
  const windows=[...new Map(coverage.flatMap(row=>row.periods.map(period=>[period.id,period] as const))).values()];
  const uncovered=coverage.filter(row=>!row.periods.length);
  return <section aria-label="Programme coverage review" className="space-y-4 text-xs leading-6 text-slate-700">
    <h3 className="text-sm font-semibold text-slate-900">Published windows</h3>
    {windows.map(period=><article key={period.id} className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><h4 className="min-w-0 flex-1 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{period.name}</h4><WindowScheduleStatus lifecycleStatus={period.lifecycleStatus} effectiveStatus={period.effectiveStatus}/></div>
      <div><p className="mb-1 text-slate-500">Programmes</p><ul className="space-y-1">{coverage.filter(row=>row.periods.some(item=>item.id===period.id)).map(row=><li key={row.programme}>{row.programme}</li>)}</ul></div>
      <div className="border-t border-slate-100 pt-3"><p className="mb-2 text-slate-500">Malaysia time (UTC+08:00)</p><dl className="grid gap-3 sm:grid-cols-2">{[['Opens',period.opensAt],['Closes',period.closesAt]].map(([label,value])=><div key={label}><dt className="text-slate-500">{label}</dt><dd className="font-medium text-slate-900"><time dateTime={value}>{formatMalaysiaDateTime(value).replace(' (Malaysia, UTC+08:00)','')}</time></dd></div>)}</dl></div>
    </article>)}
    {uncovered.length?<div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="font-semibold text-amber-900">No published window. New submissions will be blocked.</p><ul className="space-y-1 text-amber-900">{uncovered.map(row=><li key={row.programme}>{row.programme}</li>)}</ul></div>:null}
  </section>;
}

const activities:OperationalActivity[]=['SUPERVISOR_APPLICATION','PANEL_RECOMMENDATION'];
const activityName=(value:OperationalActivity)=>value==='SUPERVISOR_APPLICATION'?'Supervisor applications':'Panel recommendations';
const appointmentClosureLabel=(period:OperationalPeriod)=>period.effectiveStatus==='ENDED'?'Close period':'Close submissions early';
const errorMessage=(failure:unknown)=>failure instanceof Error?failure.message:'The records could not be loaded.';
type Extension={target:DeadlineExtensionTarget;name:string;taskId?:number};
const canGrantLateSubmission=(task:EvaluationPreviewTask)=>task.status!=='SUBMITTED'&&task.canGrantCompletionWindow&&task.periodEffectiveStatus==='CLOSED'&&!task.canSubmit;
type Action={kind:'publish';period:OperationalPeriod;started:boolean}|{kind:'close'|'archive';period:OperationalPeriod}|{kind:'enforcement';activity:OperationalActivity;enabled:boolean;noWindows:boolean}|{kind:'revoke-appointment';id:number}|{kind:'revoke-marks';id:number};

const appointmentCaseKey = (candidate: OperationalExceptionCandidate) => `${candidate.studentId}:${candidate.participantId}`;

function ExtensionSelectionControls({ noun, matching, selected, allMatchingSelected, onSelectMatching, onClear }: {
  noun: string;
  matching: number;
  selected: number;
  allMatchingSelected: boolean;
  onSelectMatching: () => void;
  onClear: () => void;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <p className="text-xs font-semibold text-slate-700" role="status">Eligible {noun} · {matching} · {selected} selected</p>
    <div className="flex flex-wrap gap-2">
      <PortalButton type="button" size="sm" disabled={!matching || allMatchingSelected} onClick={onSelectMatching}>Select all matching ({matching})</PortalButton>
      {selected > 0 && <PortalButton type="button" size="sm" onClick={onClear}>Clear selection</PortalButton>}
    </div>
  </div>;
}

function ExtensionSelectionTable({ label, columns, children }: {
  label?: string;
  columns: { label: string; widthClass: string }[];
  children: React.ReactNode;
}) {
  return <table aria-label={label} className="w-full table-fixed text-left text-xs">
    <colgroup>{columns.map(column => <col key={column.label} className={column.widthClass} />)}</colgroup>
    <thead className="bg-slate-50 text-slate-600"><tr>{columns.map(column =>
      <th key={column.label} scope="col" className="px-3 py-3 font-semibold sm:px-4">{column.label}</th>
    )}</tr></thead>
    <tbody className="divide-y divide-slate-100">{children}</tbody>
  </table>;
}

function AppointmentExtensionCases({ candidates, selected, onSelect, showSupervisor }: {
  candidates: OperationalExceptionCandidate[];
  selected: string[];
  onSelect: React.Dispatch<React.SetStateAction<string[]>>;
  showSupervisor: boolean;
}) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const filtered = candidates.filter(candidate => [candidate.studentName, candidate.matricNo ?? candidate.studentId,
    candidate.programme, showSupervisor ? candidate.participantName : ''].join(' ').toLocaleLowerCase().includes(query));
  const { rows, ...pagination } = useTablePage(filtered, query);
  const selectedKeys = new Set(selected);
  const matchingKeys = filtered.map(appointmentCaseKey);
  const columns = [
    { label: 'Student', widthClass: 'w-[38%]' },
    { label: 'Programme', widthClass: showSupervisor ? 'w-[31%]' : 'w-[62%]' },
    ...(showSupervisor ? [{ label: 'Supervisor', widthClass: 'w-[31%]' }] : []),
  ];

  return <section aria-label="Appointment extension cases" className="space-y-3">
    <label className="form-label block">Search eligible cases
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder={showSupervisor ? 'Student name, matric no., programme or supervisor' : 'Student name, matric no. or programme'}
        className="form-control form-control-md mt-2 w-full" />
    </label>
    <ExtensionSelectionControls noun="cases" matching={matchingKeys.length} selected={selected.length}
      allMatchingSelected={matchingKeys.every(key => selectedKeys.has(key))}
      onSelectMatching={() => onSelect(current => [...new Set([...current, ...matchingKeys])])}
      onClear={() => onSelect([])} />
    {rows.length ? <div className="overflow-hidden rounded-lg border border-slate-200">
      <ExtensionSelectionTable label="Eligible appointment cases" columns={columns}>
        {rows.map(candidate => {
          const key = appointmentCaseKey(candidate);
          const matric = candidate.matricNo ?? candidate.studentId;
          return <tr key={key} className={selectedKeys.has(key) ? 'bg-blue-50/60' : 'bg-white'}>
            <td className="px-3 py-4 align-top sm:px-4">
              <label className="flex cursor-pointer items-start gap-2">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-brand-navy"
                  aria-label={`Select ${candidate.studentName}, ${matric}${showSupervisor && candidate.participantName ? `, ${candidate.participantName}` : ''}`}
                  checked={selectedKeys.has(key)} onChange={event => {
                    const checked = event.target.checked;
                    onSelect(current => checked ? [...current, key] : current.filter(value => value !== key));
                  }} />
                <span className="min-w-0 [overflow-wrap:anywhere]"><span className="block font-semibold text-slate-900">{candidate.studentName}</span><span className="mt-1 block text-slate-500">{matric}</span></span>
              </label>
            </td>
            <td className="px-3 py-4 align-top text-slate-600 sm:px-4 [overflow-wrap:anywhere]">{candidate.programme || 'Not recorded'}</td>
            {showSupervisor && <td className="px-3 py-4 align-top text-slate-800 sm:px-4 [overflow-wrap:anywhere]">{candidate.participantName || 'Not recorded'}</td>}
          </tr>;
        })}
      </ExtensionSelectionTable>
      <TablePagination {...pagination} noun="cases" label="Eligible case pagination" />
    </div> : <EmptyState compact announce title={candidates.length ? 'No cases match your search.' : 'No eligible cases available.'} />}
  </section>;
}

function WindowDateTime({value}:{value:string}) {
  const local=toMalaysiaDateTimeLocalValue(value);
  if(!local) return <span className="card-description">{formatMalaysiaDateTime(value)}</span>;
  const time=new Date(value).toLocaleTimeString('en-MY',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit'});
  return <time dateTime={value} className="card-description block"><span className="block whitespace-nowrap">{formatMalaysiaDate(value)}</span><span className="block whitespace-nowrap mt-1">{time} MYT</span></time>;
}

const windowStamp=(value:string)=>formatMalaysiaDateTime(value).replace(' (Malaysia, UTC+08:00)','');

/** Match appointment history rows; only show fields whose displayed value changed. */
export function OperationalHistory({events}:{events:OperationalHistoryEvent[]}) {
  const root=useRef<HTMLElement>(null);
  const ordered=[...events].sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()||b.id-a.id);
  const identity=ordered.map(event=>event.id).join(',');
  const {rows,...pagination}=useTablePage(ordered,identity);
  const restoreFocus=()=>{
    const heading=root.current?.closest('details')?.querySelector('summary')??root.current;
    heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'nearest'});
  };
  if(!events.length)return <EmptyState compact title="No window changes recorded." />;
  const labels:Record<string,string>={CREATE:'Window created',UPDATE:'Window updated',PUBLISH:'Window published',CLOSE:'Submissions closed',ARCHIVE:'Window archived',EXTEND:'Deadline extended',GRANT:'Extra time granted',RENEW:'Extra time renewed',REVOKE:'Extra time revoked'};
  const fields:[string,string,(value:unknown)=>string][]=[
    ['name','Name',value=>String(value??'')],
    ['opensAt','Opens',value=>typeof value==='string'?windowStamp(value):''],
    ['closesAt','Closes',value=>typeof value==='string'?windowStamp(value):''],
    ['deadline','Deadline',value=>typeof value==='string'?windowStamp(value):''],
    ['programmeScope','Programme scope',value=>value==='ALL'?'All programmes':'Selected programmes'],
    ['programmes','Programmes',value=>Array.isArray(value)?[...value].sort().join(', '):''],
    ['evaluatorRoles','Evaluator roles',value=>Array.isArray(value)?[...value].sort().map(role=>role==='SUPERVISOR'?'Supervisor':role==='PANEL'?'Panel':String(role)).join(', '):''],
  ];
  return <section ref={root} tabIndex={-1} aria-label="Window change history" className="outline-none"><ol aria-label="Period change history" className="divide-y divide-slate-200">{rows.map(event=>{
    const changes=event.action==='CREATE'?[]:fields.flatMap(([key,label,format])=>{
      if(!(key in event.before)||!(key in event.after))return [];
      const before=format(event.before[key]),after=format(event.after[key]);
      return before!==after?[{label,before,after}]:[];
    });
    return <li key={event.id} className="space-y-2 py-5 first:pt-0 last:pb-0 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><p className="card-value">{labels[event.action]??event.action.replaceAll('_',' ').toLowerCase().replace(/^./,letter=>letter.toUpperCase())}</p><time dateTime={event.createdAt} className="card-caption text-slate-500">{windowStamp(event.createdAt)}</time></div>
      <p className="card-description">{event.actorName}</p>
      {changes.length?<dl className="space-y-2">{changes.map(change=><div key={change.label} className="grid gap-1 sm:grid-cols-[7rem_minmax(0,1fr)]"><dt className="card-description">{change.label}</dt><dd className="text-sm leading-6 text-slate-700"><span className="text-slate-500">{change.before||'Not set'}</span> → {change.after||'Not set'}</dd></div>)}</dl>:null}
      {event.reason?<p className="card-description whitespace-pre-wrap">{event.reason}</p>:null}
    </li>;
  })}</ol><div className="mt-5"><TablePagination {...pagination} noun="changes" label="History pages"
    onPage={next=>{pagination.onPage(next);restoreFocus();}}
  /></div></section>;
}

export function CalendarPeriodLinkFields({entries,selectedId,onChange}: {
  entries:SemesterTimelineEntry[];selectedId:string;onChange:(value:string)=>void;
}) {
  return <div className="space-y-3"><p className="card-description">Owning period dates will appear on the selected calendar event. Choose the event explicitly after reviewing its meaning.</p>
    {entries.length?<label className="form-label block">Calendar event<PortalSelect className="form-control form-control-md mt-1" value={selectedId} onChange={event=>onChange(event.target.value)}><option value="">Select an unlinked calendar event</option>{entries.map(entry=><option key={entry.id} value={entry.id}>{entry.title} · {entry.level} · {formatMalaysiaDate(entry.deadlineStart)} to {formatMalaysiaDate(entry.deadlineEnd)}</option>)}</PortalSelect></label>:<p className="card-description">Create or import an informational calendar event first, then return here to link it.</p>}


  </div>;
}

export function DeadlineExtensionScopeFields({kind,value,onChange,everyoneAllowed}: {
  kind:DeadlineExtensionTarget['kind'];value:'everyone'|'selected';onChange:(value:'everyone'|'selected')=>void;everyoneAllowed:boolean;
}) {
  return <label className="form-label block">Apply to<PortalSelect className="form-control form-control-md mt-1" value={value} onChange={event=>onChange(event.target.value as 'everyone'|'selected')}><option value="everyone" disabled={!everyoneAllowed}>Everyone in period scope</option>{kind!=='event'?<option value="selected">{kind==='appointment'?'Selected cases':'Selected cases / tasks'}</option>:null}</PortalSelect></label>;
}

interface OperationalPeriodManagementProps {
  semesterId:number; semesterLifecycle:AcademicSemesterLifecycle; semesterStatus?:AcademicSemesterEffectiveStatus; entries:SemesterTimelineEntry[]; onTimelineRefresh:()=>Promise<unknown>|void; onInteractionChange?:(busy:boolean)=>void;manageLinkedWindow?:boolean;periodAnchor?:string;calendarStatus?:PeriodCalendarStatus;semesterLabel?:string;completionTaskId?:number;
  completionReturn?:{backLabel:string;onBack:()=>void};
}

export function OperationalPeriodManagement(props:OperationalPeriodManagementProps) {
  return <DecisionFeedbackProvider scopeKey={`operational-periods:${props.semesterId}`}><OperationalPeriodManagementContent {...props}/></DecisionFeedbackProvider>;
}

function OperationalPeriodManagementContent({semesterId,semesterLifecycle,semesterStatus=semesterLifecycle,entries,onTimelineRefresh,onInteractionChange,manageLinkedWindow,periodAnchor,calendarStatus='ready',semesterLabel,completionTaskId,completionReturn}:OperationalPeriodManagementProps) {
  const calendarEditable=canEditTimelineSemester(semesterStatus);
  const canFinalizeAppointmentWindow=canEditTimelineSemester(semesterLifecycle);
  const [data,setData]=useState<OperationalPeriodsResponse|null>(null);
  const [marks,setMarks]=useState<EvaluationPeriodOption[]>([]);
  const [tasks,setTasks]=useState<EvaluationPreviewTask[]>([]);
  const [programmes,setProgrammes]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState<string|null>(null);
  const generation=useRef(0);
  const focusedAnchor=useRef('');
  const openedCompletionGrant=useRef('');
  const [createOpen,setCreateOpen]=useState(false);
  const [activeTab,setActiveTab]=useState<OperationalActivity|'MARKS'>('SUPERVISOR_APPLICATION');
  const appointmentWindows=data?.periods.filter(period=>period.activity===activeTab)??[];
  const {rows:pageAppointmentWindows,...appointmentPagination}=useTablePage(appointmentWindows,`${semesterId}:${activeTab}`);
  const {rows:pageMarks,...marksPagination}=useTablePage(marks,semesterId);
  const [formError,setFormError]=useState('');
  const [formNotice,setFormNotice]=useState('');
  const [formBlocked,setFormBlocked]=useState(false);
  const [creationLinkConflict,setCreationLinkConflict]=useState(false);
  const formSubmission=useRef(createDecisionSubmission());
  const initialForm=useRef('');
  const feedback=useDecisionFeedback()!;
  const [editingPeriod,setEditingPeriod]=useState<OperationalPeriod|null>(null);
  const [editReason,setEditReason]=useState('');
  const [timelineEntryId,setTimelineEntryId]=useState('');
  const [activity,setActivity]=useState<OperationalActivity>('SUPERVISOR_APPLICATION');
  const [name,setName]=useState('');
  const [programmeScope,setProgrammeScope]=useState<'ALL'|'SELECTED'>('ALL');
  const [selectedProgrammes,setSelectedProgrammes]=useState<string[]>([]);
  const [opensAt,setOpensAt]=useState('');
  const [closesAt,setClosesAt]=useState('');
  const formSnapshot=JSON.stringify([activity,name,programmeScope,selectedProgrammes,opensAt,closesAt,editReason,timelineEntryId]);
  const formDirty=createOpen&&formSnapshot!==initialForm.current;
  const [action,setAction]=useState<Action|null>(null);
  const [actionReason,setActionReason]=useState('');
  const [actionConfirmed,setActionConfirmed]=useState(false);
  const [managed,setManaged]=useState<{kind:'appointment'|'marks';id:number}|null>(null);
  const [calendarBusy,setCalendarBusy]=useState(false);
  const [extensionsOpen,setExtensionsOpen]=useState(false);
  const extensionOrigin=useRef<{top:number;focused:HTMLElement|null}|null>(null);
  const previousExtensionsOpen=useRef(false);
  useEffect(()=>{
    if(previousExtensionsOpen.current&&!extensionsOpen){
      const origin=extensionOrigin.current;
      requestAnimationFrame(()=>{origin?.focused?.focus({preventScroll:true});window.scrollTo({top:origin?.top??0,behavior:'instant'});});
    }
    previousExtensionsOpen.current=extensionsOpen;
  },[extensionsOpen]);
  const [extension,setExtension]=useState<Extension|null>(null);
  const [scope,setScope]=useState<'everyone'|'selected'>('everyone');
  const initialExtension=useRef<{scope:'everyone'|'selected';deadline:string}>({scope:'everyone',deadline:''});
  const [deadline,setDeadline]=useState('');
  const [reason,setReason]=useState('');
  const [taskSearch,setTaskSearch]=useState('');
  const [candidates,setCandidates]=useState<OperationalExceptionCandidate[]|null>(null);
  const [selectedCaseKeys,setSelectedCaseKeys]=useState<string[]>([]);
  const [taskIds,setTaskIds]=useState<number[]>([]);
  const [detailLoading,setDetailLoading]=useState(false);
  const [detailError,setDetailError]=useState<string|null>(null);
  const [history,setHistory]=useState<{kind:'appointment'|'marks';id:number;name:string}|null>(null);
  const detailGeneration=useRef(0);
  const candidateGeneration=useRef(0);
  const [mutationBusy,setMutationBusy]=useState(false);
  const interacting=createOpen||managed!==null||action!==null||extension!==null||calendarBusy||mutationBusy;
  useEffect(()=>{onInteractionChange?.(interacting);},[interacting,onInteractionChange]);
  useEffect(()=>()=>onInteractionChange?.(false),[onInteractionChange]);

  const load=useCallback(async()=>{
    const version=++generation.current;setLoading(true);setError(null);
    try {
      const [periods,marksPeriods,preview,options]=await Promise.all([getOperationalPeriods(semesterId),getEvaluationPeriods(true),getEvaluationPreviewTasks(),getMarksProgrammeOptions()]);
      if(version!==generation.current)return;
      setData(periods);setMarks(marksPeriods.filter(period=>period.semesterId===semesterId));setTasks(preview);setProgrammes(getOperationalProgrammeOptions(options));
    }catch(failure){if(version===generation.current){setError(errorMessage(failure));throw failure;}}
    finally{if(version===generation.current)setLoading(false);}
  },[semesterId]);
  useEffect(()=>{void load().catch(()=>{});return()=>{generation.current+=1;detailGeneration.current+=1;candidateGeneration.current+=1;};},[load]);

  useEffect(()=>{
    if(loading||error)return;
    const followAnchor=()=>{
      const hash=periodAnchor??window.location.hash;
      if(hash==='#period-panel-MARKS') {
        if(focusedAnchor.current===hash)return;
        if(activeTab!=='MARKS'){setActiveTab('MARKS');return;}
        focusedAnchor.current=hash;
        document.getElementById('period-panel-MARKS')?.focus();
        return;
      }
      const anchor=parsePeriodAnchor(hash);
      if(!anchor){focusedAnchor.current='';return;}
      if(focusedAnchor.current===hash)return;
      const targetTab=anchor.kind==='marks'?'MARKS':data?.periods.find(period=>period.id===anchor.id)?.activity;
      if(!targetTab)return;
      if(targetTab!==activeTab){setActiveTab(targetTab);return;}
      if(manageLinkedWindow){
        const exists=anchor.kind==='marks'?marks.some(period=>period.id===anchor.id):data?.periods.some(period=>period.id===anchor.id);
        if(exists){focusedAnchor.current=hash;setHistory(null);setManaged({kind:anchor.kind,id:anchor.id});}
        else if (completionTaskId && anchor.kind==='marks') {
          focusedAnchor.current=hash;
          feedback('The evaluation period is no longer available for this task. Return to the source record and review its current status.','warning');
        }
        return;
      }
      const target=document.getElementById(`${anchor.kind==='marks'?'marks':'operational'}-period-${anchor.id}`);
      if(target){focusedAnchor.current=hash;target.scrollIntoView({block:'start'});target.focus({preventScroll:true});return;}
      const windows=anchor.kind==='marks'?marks:appointmentWindows;
      const pagination=anchor.kind==='marks'?marksPagination:appointmentPagination;
      const index=windows.findIndex(period=>period.id===anchor.id);
      if(index>=0){
        const targetPage=Math.floor(index/pagination.pageSize)+1;
        if(targetPage!==pagination.page)pagination.onPage(targetPage);
      }
    };
    followAnchor();window.addEventListener('hashchange',followAnchor);
    return()=>{window.removeEventListener('hashchange',followAnchor);};
  },[loading,error,data,marks,activeTab,periodAnchor,manageLinkedWindow,completionTaskId,feedback,
    appointmentPagination.page,appointmentPagination.pageSize,marksPagination.page,marksPagination.pageSize]);

  const refreshHistory=useCallback(async()=>{
    if(!history)return;
    const version=++detailGeneration.current;setDetailLoading(true);setDetailError(null);
    try{
      if(history.kind==='marks') {
        const period=await getEvaluationPeriod(history.id);
        if(version===detailGeneration.current)setMarks(values=>values.map(value=>value.id===period.id?period:value));
      }
    }catch(failure){if(version===detailGeneration.current)setDetailError(errorMessage(failure));throw failure;}
    finally{if(version===detailGeneration.current)setDetailLoading(false);}
  },[history]);
  useEffect(()=>{void refreshHistory().catch(()=>{});return()=>{detailGeneration.current+=1;};},[refreshHistory]);

  const openExtension=useCallback((value:Extension)=>{
    initialExtension.current={scope:value.target.kind==='marks'&&value.target.allowEveryone===false?'selected':'everyone',deadline:value.taskId?'':value.target.kind==='event'?value.target.closesAt?.slice(0,10)??'':toMalaysiaDateTimeLocalValue(value.target.closesAt)};
    ++candidateGeneration.current;setHistory(null);setExtension(value);setScope(initialExtension.current.scope);setDeadline(initialExtension.current.deadline);setReason('');setTaskSearch('');setTaskIds([]);setCandidates(null);setSelectedCaseKeys([]);setDetailError(null);setDetailLoading(false);
  },[]);
  const loadAppointmentCases=async(id:number)=>{
    const version=++candidateGeneration.current;setDetailLoading(true);setDetailError(null);
    try{const result=await getOperationalExceptionCandidates(id);if(version===candidateGeneration.current)setCandidates(result.candidates);}
    catch(failure){if(version===candidateGeneration.current)setDetailError(errorMessage(failure));}
    finally{if(version===candidateGeneration.current)setDetailLoading(false);}
  };
  const selectExtensionScope=(value:'everyone'|'selected')=>{
    setScope(value);
    if(value==='selected'&&extension?.target.kind==='appointment'&&candidates===null&&!detailLoading&&!detailError){
      void loadAppointmentCases(extension.target.id);
    }
  };
  const refreshAll=async()=>{await load();await onTimelineRefresh();};
  const runMutation=async(save:()=>Promise<unknown>,refresh:()=>Promise<unknown>=refreshAll)=>{
    setMutationBusy(true);
    try{return await completeDecision(save,refresh);}finally{setMutationBusy(false);}
  };
  const confirmCreate=()=>runMutation(async()=>{
    if(!calendarEditable)throw new Error('Appointment periods require a Draft or Active semester.');
    const opening=malaysiaDeadline(opensAt),closing=malaysiaDeadline(closesAt);
    if(new Date(opening)>=new Date(closing))throw new Error('The deadline must be later than the opening time.');
    if(!name.trim())throw new Error('A period name is required.');
    if(programmeScope==='SELECTED'&&!selectedProgrammes.length)throw new Error('Select at least one programme.');
    const payload={semesterId,activity,name:name.trim(),programmeScope,programmes:programmeScope==='ALL'?[]:selectedProgrammes,opensAt:opening,closesAt:closing};
    if(editingPeriod){
      if(!editReason.trim())throw new Error('A reason for the change is required.');
      const {semesterId:_,activity:__,...editable}=payload;
      await updateOperationalPeriod(editingPeriod.id,{...editable,expectedRevision:editingPeriod.revision,reason:editReason.trim()});
    }else {
      if(timelineEntryId&&(calendarStatus!=='ready'||!entries.some(entry=>String(entry.id)===timelineEntryId&&!entry.operationalPeriodId&&!entry.marksPeriodId)))throw new Error('Reload calendar events and choose an available event before saving.');
      await createOperationalPeriod({...payload,...(timelineEntryId?{timelineEntryId:Number(timelineEntryId)}:{})});
    }
  });
  const hasRemainingWindow = (activity: OperationalActivity) => data?.periods.some(period =>
    period.activity === activity && period.lifecycleStatus === 'PUBLISHED' && Date.parse(period.closesAt) > Date.now()
  );
  const confirmAction=async()=>{
    if(!action)return false;
    if (action.kind === 'publish') {
      if (Date.parse(action.period.closesAt) <= Date.now()) {
        throw new Error('This window has expired. Edit the draft and set a future closing date and time.');
      }
      if (!action.started && Date.parse(action.period.opensAt) <= Date.now()) {
        throw new Error('The opening time has passed. Close this dialog and review the window again.');
      }
    }
    if (action.kind === 'enforcement' && action.enabled && !action.noWindows && !hasRemainingWindow(action.activity)) {
      throw new Error('The last window has ended. Close this dialog and review date restrictions again.');
    }
    const finalizingWindow=canFinalizeAppointmentWindow&&(action.kind==='close'||action.kind==='archive');
    if(!calendarEditable&&!finalizingWindow&&action.kind!=='revoke-marks'&&action.kind!=='revoke-appointment')throw new Error('Appointment period changes require a Draft or Active semester.');
    if(action.kind!=='publish'&&!actionReason.trim())throw new Error('A reason is required.');
    if(action.kind==='enforcement'&&action.enabled&&!actionConfirmed)throw new Error('Confirm the programme coverage and submission rules first.');
    return runMutation(async()=>{
      if(action.kind==='publish')return publishOperationalPeriod(action.period.id,action.period.revision,action.started);
      if(action.kind==='close'||action.kind==='archive')return transitionOperationalPeriod(action.period.id,action.kind,action.period.revision,actionReason.trim());
      if(action.kind==='enforcement')return setOperationalEnforcement({semesterId,activity:action.activity,enabled:action.enabled,reason:actionReason.trim(),...(action.enabled&&action.noWindows?{confirmNoWindows:true}:{})});
      if(action.kind==='revoke-appointment')return revokeOperationalException(action.id,actionReason.trim());
      if(action.kind==='revoke-marks')return revokeCompletionWindow(action.id,actionReason.trim());
      throw new Error('Unknown period action.');
    },async()=>{await refreshAll();if(history)await refreshHistory();});
  };
  const openAction=(value:Action)=>{setActionReason('');setActionConfirmed(false);setAction(value);};
  const openPeriodForm=(period:OperationalPeriod|null)=>{
    setManaged(null);setHistory(null);
    formSubmission.current=createDecisionSubmission();setFormError('');setFormNotice('');setFormBlocked(false);setCreationLinkConflict(false);
    setEditingPeriod(period);setEditReason('');setTimelineEntryId('');setName(period?.name??'');
    const formActivity=period?.activity??(activeTab==='MARKS'?'SUPERVISOR_APPLICATION':activeTab);
    setActivity(formActivity);setProgrammeScope(period?.programmeScope??'ALL');
    setSelectedProgrammes(period?.programmes??[]);setOpensAt(toMalaysiaDateTimeLocalValue(period?.opensAt));
    setClosesAt(toMalaysiaDateTimeLocalValue(period?.closesAt));setCreateOpen(true);
    initialForm.current=JSON.stringify([formActivity,period?.name??'',period?.programmeScope??'ALL',period?.programmes??[],toMalaysiaDateTimeLocalValue(period?.opensAt),toMalaysiaDateTimeLocalValue(period?.closesAt),'','']);
  };
  const savePeriodForm=async()=>{
    if(formSubmission.current.isBusy()||formSubmission.current.isBlocked()||mutationBusy)return;
    setFormError('');
    try {
      const result=await formSubmission.current.run(confirmCreate);
      if(!result.started)return;
      const outcome=savedDecisionFeedback('Submission window saved.',result.value);
      feedback(outcome.message,outcome.tone,undefined,outcome.retryRefresh);
      setCreateOpen(false);
    }catch(failure){const outcome=decisionFailure(failure);setFormError(outcome.message);setFormBlocked(outcome.blocked);setCreationLinkConflict(!editingPeriod&&!!timelineEntryId&&typeof failure==='object'&&failure!==null&&'status' in failure&&failure.status===409);}
  };
  const openHistory=(value:NonNullable<typeof history>)=>{
    candidateGeneration.current+=1;setExtension(null);setDetailLoading(false);setDetailError(null);setHistory(value);
  };
  const scopedTasks=tasks.filter(task=>task.periodId===(extension?.target.kind==='marks'?extension.target.id:history?.kind==='marks'?history.id:null));
  const eligibleTasks=scopedTasks.filter(task=>task.taskId&&task.status!=='SUBMITTED'&&task.canGrantCompletionWindow);
  const individualTask=extension?.taskId ? scopedTasks.find(task=>task.taskId===extension.taskId&&canGrantLateSubmission(task)) : undefined;
  const taskQuery=taskSearch.trim().toLocaleLowerCase();
  const filteredEligibleTasks=eligibleTasks.filter(task=>!taskQuery||`${task.studentName} ${task.studentId} ${task.panelMember} ${task.evaluatorRoleLabel??task.evaluatorRole??''}`.toLocaleLowerCase().includes(taskQuery));
  const {rows:visibleEligibleTasks,...taskPagination}=useTablePage(filteredEligibleTasks,`${extension?.name??''}:${taskSearch}`);
  const allFilteredTasksSelected=filteredEligibleTasks.length>0&&filteredEligibleTasks.every(task=>taskIds.includes(task.taskId!));
  const linkableEntries=entries.filter(entry=>!entry.operationalPeriodId&&!entry.marksPeriodId);
  const selectedCalendarEvent=linkableEntries.find(entry=>String(entry.id)===timelineEntryId);
  const editingLinkedEvents=editingPeriod?entries.filter(entry=>entry.operationalPeriodId===editingPeriod.id):[];
  const extensionPeriod=extension?.target.kind==='appointment'?data?.periods.find(period=>period.id===extension.target.id):undefined;
  const selectedKeySet = new Set(selectedCaseKeys);
  const selectedCases = candidates?.filter(candidate => selectedKeySet.has(appointmentCaseKey(candidate))) ?? [];
  const appointmentExtension=extension?.target.kind==='appointment';
  const appointmentCasePeriodId=scope==='selected'&&extension?.target.kind==='appointment'?extension.target.id:undefined;
  const extensionLinkedEvents=extension?entries.filter(entry=>extension.target.kind==='appointment'?entry.operationalPeriodId===extension.target.id:extension.target.kind==='marks'?entry.marksPeriodId===extension.target.id:false):[];
  const extensionEnforced=!!extensionPeriod&&!!data?.enforcement[extensionPeriod.activity];
  const managedAppointment=managed?.kind==='appointment'?data?.periods.find(period=>period.id===managed.id):null;
  const managedMarks=managed?.kind==='marks'?marks.find(period=>period.id===managed.id):null;
  const managedWindow=managedAppointment??managedMarks;
  const recordReady=!loading&&!error;
  const anchor=completionTaskId ? parsePeriodAnchor(periodAnchor??'') : null;
  const scopedGrantTaskId=anchor?.kind==='marks'&&anchor.id===managedMarks?.id ? completionTaskId : undefined;
  const linkedTask=scopedGrantTaskId ? tasks.find(task=>task.taskId===scopedGrantTaskId&&task.periodId===managedMarks?.id) : undefined;
  const scopedGrantTask=linkedTask&&canGrantLateSubmission(linkedTask)?linkedTask:undefined;
  const openIndividualGrant=useCallback((period:EvaluationPeriodOption, taskId:number)=>openExtension({
    name:period.name,taskId,target:{kind:'marks',id:period.id,closesAt:period.closesAt,allowEveryone:false},
  }),[openExtension]);
  useEffect(()=>{
    if(!recordReady||!managedMarks||!scopedGrantTask?.taskId)return;
    const key=`${managedMarks.id}:${scopedGrantTask.taskId}`;
    if(openedCompletionGrant.current===key)return;
    openedCompletionGrant.current=key;
    void openIndividualGrant(managedMarks,scopedGrantTask.taskId);
  },[recordReady,managedMarks,scopedGrantTask,openIndividualGrant]);
  useEffect(()=>{
    if(managed&&data&&!loading&&!error&&!managedWindow){setManaged(null);setHistory(null);feedback('This window is no longer available. The overview has been refreshed.','warning');}
  },[managed,data,loading,error,managedWindow,feedback]);
  const coverage=action?.kind==='enforcement'?programmeWindowCoverage(data?.periods.filter(period=>period.activity===action.activity)??[],programmes):[];
  const openManaged=(kind:'appointment'|'marks',id:number)=>{setHistory(null);setExtensionsOpen(false);setManaged({kind,id});};
  const selectActivity=(code:OperationalActivity|'MARKS')=>{setActiveTab(code);setHistory(null);requestAnimationFrame(()=>document.getElementById(`period-panel-${code}`)?.focus({preventScroll:true}));};
  const historyContent=history?<section aria-label="Window history" className="space-y-5">
      {history.kind==='appointment'?<OperationalHistory events={data?.periods.find(period=>period.id===history.id)?.history??[]}/>:<OperationalHistory events={(marks.find(period=>period.id===history.id)?.auditEvents??[]).map(event=>({...event,before:event.beforeValues,after:event.afterValues}))}/>}
    </section>:null;

  const expiredDraft = managedAppointment?.lifecycleStatus === 'DRAFT' && Date.parse(managedAppointment.closesAt) <= Date.now();
  const started = action?.kind === 'publish' && action.started;
  const restricted = action?.kind === 'publish' && data?.enforcement[action.period.activity];
  const opensImmediately = started && restricted && semesterStatus === 'ACTIVE';
  const publicationMessage = started
    ? restricted
      ? opensImmediately
        ? 'The opening time has passed. Publishing will let eligible participants in the covered programmes submit immediately.'
        : 'The opening time has passed. Participants can only submit while the semester is active and the window is open.'
      : 'The opening time has passed. Date restrictions are off. Publishing this schedule will not change who can submit.'
    : restricted
      ? 'Date restrictions are enabled. Publishing makes these dates apply to new submissions for the covered programmes. Existing requests remain reviewable.'
      : 'Publishing makes this schedule available. Dates will not restrict submissions until date restrictions are enabled for this activity.';
  const decisionDialogs = <>
    <DecisionDialog isOpen={!!action} size={action?.kind==='enforcement'&&action.enabled?'wide':'default'} decisionKey={action?JSON.stringify(action):undefined} title={action?.kind==='publish'?(opensImmediately ? 'Publish and open this window now?' : 'Publish submission window'):action?.kind==='close'?appointmentClosureLabel(action.period):action?.kind==='archive'?'Archive submission window':action?.kind==='enforcement'?`${action.enabled?'Enable':'Turn off'} date restrictions`:'Revoke extra time'} context={action&&'period' in action?action.period.name:action?.kind==='enforcement'?activityName(action.activity):undefined} message={action?.kind==='publish'?publicationMessage:action?.kind==='enforcement'&&action.enabled?'New submissions will require an open published window or approved personal extra time. Existing requests remain available for approval or rejection.':action?.kind==='enforcement'?'New submissions will no longer be limited by these window dates. Normal semester and eligibility rules still apply.':action?.kind==='close'?(data?.enforcement[action.period.activity]?'Closing this period ends submission access through this window, including any remaining personal extra time. Existing requests remain reviewable.':'Closing records the window as closed. Date restrictions are off, so eligible users can still make new submissions. Existing requests remain reviewable.'):'Record the reason for this change.'} confirmLabel={started ? (opensImmediately ? 'Publish and open' : 'Publish schedule') : 'Confirm change'} successMessage="Period control updated." standaloneGuard busy={mutationBusy} dirty={!!actionReason.trim()||actionConfirmed} canConfirm={action?.kind==='publish'||!!actionReason.trim()&&(action?.kind!=='enforcement'||!action.enabled||actionConfirmed)} onConfirm={confirmAction} onReload={refreshAll} onClose={()=>setAction(null)}>
      {action?.kind==='enforcement'&&action.enabled?<div className="space-y-6">{action.noWindows && (
        <AlertMessage type="warning" title="No open or upcoming windows" message="All published windows for this activity have ended. If you enable date restrictions, only participants with approved extra time can submit. To accept other submissions, publish a new window or extend a deadline." />
      )}<ProgrammeCoverageReview coverage={coverage}/><label className="flex cursor-pointer items-start gap-3 rounded-lg bg-slate-50 p-4 text-xs font-normal leading-6 text-slate-700"><input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={actionConfirmed} onChange={event=>setActionConfirmed(event.target.checked)}/><span className="min-w-0">{action.noWindows ? 'I understand that new submissions will be blocked without approved extra time.' : 'I have reviewed programme coverage, opening and closing times, including programmes that will be blocked.'}</span></label></div>:null}
      {action?.kind==='publish'?<p className="card-description">{formatMalaysiaDateTime(action.period.opensAt)} to {formatMalaysiaDateTime(action.period.closesAt)}<br/>{action.period.programmeScope==='ALL'?'All programmes':action.period.programmes.join(', ')}</p>:<label className="form-label block">Reason<textarea className="form-control form-control-md mt-1" rows={3} required value={actionReason} onChange={event=>setActionReason(event.target.value)}/></label>}
    </DecisionDialog>
    <DecisionDialog isOpen={!!extension} size={appointmentExtension||(extension?.target.kind==='marks'&&!extension.taskId)?'extra-wide':'default'} fixedHeight={appointmentExtension} decisionKey={extension?`${extension.target.kind}:${extension.target.id}:${extension.taskId??''}`:undefined} title={extension?.taskId?'Grant individual extra time':'Extend deadline'} context={extension?.name} message={extension?.target.kind==='marks'?null:'Use a common deadline for everyone or grant extra time to selected eligible cases. Enter exact Malaysia time and a reason.'} confirmLabel={extension?.taskId?'Grant extra time':'Save extension'} successMessage={extension?.taskId?'Individual extra time granted.':'Deadline extension saved.'} standaloneGuard dirty={!!reason.trim()||scope!==initialExtension.current.scope||deadline!==initialExtension.current.deadline||scope==='selected'&&(selectedCases.length>0||taskIds.length>0)} busy={mutationBusy} canConfirm={!!deadline&&!!reason.trim()&&(extension?.taskId?recordReady&&!!individualTask:scope==='everyone'||(extension?.target.kind==='appointment'?selectedCases.length>0&&!detailLoading&&!detailError:taskIds.length>0))} onConfirm={async()=>{
      if(!extension||extension.taskId&&(!recordReady||!individualTask))return false;
      const selectedTaskIds=extension.taskId?[extension.taskId]:taskIds;
      return runMutation(()=>submitDeadlineExtension(extension.target,extension.taskId?'selected':scope,deadline,reason,{taskIds:selectedTaskIds,cases:selectedCases}),async()=>{await load();await onTimelineRefresh();});
    }} onReload={refreshAll} onClose={()=>{candidateGeneration.current+=1;setExtension(null);}}>
      <p className="card-description">Current deadline: {extension?.target.kind==='event'&&extension.target.closesAt?`${formatMalaysiaDate(extension.target.closesAt)} (complete Malaysia day)`:formatMalaysiaDateTime(individualTask?.effectiveDueAt??extension?.target.closesAt)}</p>
      {extensionPeriod?<div className="flex flex-wrap items-center gap-2"><WindowScheduleStatus {...extensionPeriod}/><span className="card-description">{extensionEnforced?'Dates enforced':'Dates unrestricted'}</span></div>:null}
      {extension?.taskId ? individualTask
        ? <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="card-description">Student</dt><dd className="card-value">{individualTask.studentName} · {individualTask.studentId}</dd></div>
            <div><dt className="card-description">Evaluator</dt><dd className="card-value">{individualTask.panelMember} · {individualTask.evaluatorRoleLabel??individualTask.evaluatorRole}</dd></div>
          </dl>
        : <AlertMessage type="warning" title="Task eligibility changed" message="This task is no longer available for a late submission decision. Return to its Marks record and review its current status."/>
        : <DeadlineExtensionScopeFields kind={extension?.target.kind??'event'} value={scope} onChange={selectExtensionScope} everyoneAllowed={extension?.target.kind==='marks'?extension.target.allowEveryone!==false:calendarEditable}/>}
      <section aria-label="Extension impact" className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5">
        <Info className="mt-0.5 size-4 shrink-0 text-blue-700" aria-hidden="true"/>
        <div className="min-w-0 space-y-1">
          <p className="card-description text-blue-900">{extension?.taskId?'The named evaluator can submit this task until the new deadline.':extension?.target.kind==='appointment'?extensionImpact(extensionPeriod,extensionEnforced,scope,deadline):scope==='selected'?'Applies only to selected tasks; the period and linked timeline deadlines stay unchanged.':'Updates the deadline for everyone covered by this window.'}</p>
          {scope==='everyone'&&(extensionLinkedEvents.length||calendarStatus!=='ready')?<p className="card-description text-blue-800">{extensionLinkedEvents.length?`Linked calendar events: ${extensionLinkedEvents.map(entry=>entry.title||entry.detail).join(', ')}. These displayed dates will update too.`:'Any linked calendar events will follow the new common deadline.'}</p>:null}
        </div>
      </section>
      {appointmentCasePeriodId!==undefined && (detailError
        ? <ErrorState compact title="Couldn’t load eligible cases" message={detailError} onRetry={()=>void loadAppointmentCases(appointmentCasePeriodId)} />
        : detailLoading||candidates===null ? <LoadingState message="Loading eligible cases…" />
        : <AppointmentExtensionCases candidates={candidates} selected={selectedCaseKeys} onSelect={setSelectedCaseKeys}
            showSupervisor={extensionPeriod?.activity==='PANEL_RECOMMENDATION'} />)}
      {scope==='selected'&&extension?.target.kind==='marks'&&!extension.taskId?<section aria-label="Eligible unfinished evaluation tasks" className="min-w-0 space-y-3">
        <label className="form-label block">Search tasks<input type="search" value={taskSearch} onChange={event=>setTaskSearch(event.target.value)} placeholder="Student name, ID or evaluator" className="form-control form-control-md mt-2 w-full"/></label>
        <ExtensionSelectionControls noun="tasks" matching={filteredEligibleTasks.length} selected={taskIds.length}
          allMatchingSelected={allFilteredTasksSelected}
          onSelectMatching={()=>setTaskIds(current=>Array.from(new Set([...current,...filteredEligibleTasks.map(task=>task.taskId!)])))}
          onClear={()=>setTaskIds([])} />
        {!filteredEligibleTasks.length ? <EmptyState compact announce
          title={eligibleTasks.length ? 'No tasks match your search.' : 'No eligible unfinished tasks.'}
          description={eligibleTasks.length ? 'Try another student name, ID or evaluator.' : undefined} /> :
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <ExtensionSelectionTable columns={[{label:'Student',widthClass:'w-[38%]'},{label:'Evaluator / role',widthClass:'w-[31%]'},{label:'Effective deadline (MYT)',widthClass:'w-[31%]'}]}>
              {visibleEligibleTasks.map(task=><tr key={task.taskId} className={taskIds.includes(task.taskId!)?'bg-blue-50/60':'bg-white'}>
                <td className="px-3 py-4 align-top sm:px-4"><label className="flex cursor-pointer items-start gap-2"><input type="checkbox" aria-label={`Select ${task.studentName}, ${task.studentId}`} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-navy" checked={taskIds.includes(task.taskId!)} onChange={event=>setTaskIds(values=>event.target.checked?[...values,task.taskId!]:values.filter(value=>value!==task.taskId))}/><span className="min-w-0 [overflow-wrap:anywhere]"><span className="block font-semibold text-slate-900">{task.studentName}</span><span className="mt-1 block text-slate-500">{task.studentId}</span></span></label></td>
                <td className="px-3 py-4 align-top sm:px-4"><span className="block [overflow-wrap:anywhere] text-slate-800">{task.panelMember}</span><span className="mt-1 block [overflow-wrap:anywhere] text-slate-500">{task.evaluatorRoleLabel??task.evaluatorRole}</span></td>
                <td className="px-3 py-4 align-top sm:px-4 [overflow-wrap:anywhere] text-slate-600">{formatMalaysiaDateTimeCompact(task.effectiveDueAt??task.dueAt)}</td>
              </tr>)}
          </ExtensionSelectionTable>
          <TablePagination {...taskPagination} noun="tasks" label="Eligible task pagination" />
        </div>}
      </section>:null}
      <div>
        <label htmlFor="period-extension-deadline" className="form-label block">{extension?.target.kind==='event'?'New deadline (complete Malaysia day)':'New deadline (Malaysia time)'}</label>
        {extension?.target.kind==='event'
          ? <DateField id="period-extension-deadline" className="mt-1" required value={deadline} onChange={setDeadline}/>
          : <DateTimeField id="period-extension-deadline" label="New deadline (Malaysia time)" className="mt-1" required value={deadline} onChange={setDeadline}/>}
      </div>
      <label className="form-label block">Reason<textarea className="form-control form-control-md mt-1" rows={3} required value={reason} onChange={event=>setReason(event.target.value)}/></label>
    </DecisionDialog>
  </>;

  return <><DraftNavigationGuard dirty={formDirty} busy={createOpen&&mutationBusy} onDiscard={()=>setCreateOpen(false)}/>
   {loading?<PortalCard><p role="status" className="card-description">Loading submission windows…</p></PortalCard>:error?<AlertMessage type="error" title="Couldn’t load submission windows" message={error} actions={<PortalButton onClick={()=>void load().catch(()=>{})}>Retry periods</PortalButton>}/>:data?<>
    <PeriodActivityOverview data={data} marks={marks} selected={activeTab} busy={interacting} onSelect={selectActivity}/>
    <PortalCard id="operational-periods" className="period-workspace space-y-5">
     {semesterStatus==='EXPIRED'?<AlertMessage type="info" title="Semester ended" message="This semester has ended. New operational workflows are unavailable. You can review existing records and manage eligible individual Marks extensions."/>:
      semesterStatus==='CLOSED'?<AlertMessage type="info" title="Semester closed" message="This semester is closed. Historical records are available for review. Eligible individual Marks tasks can still be granted extra time."/>:null}
     {activeTab!=='MARKS'?<section id={`period-panel-${activeTab}`} tabIndex={-1} aria-label={activityName(activeTab)} className="space-y-5 outline-none">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="section-heading">{activityName(activeTab)}</h2><p className="card-description mt-1">{activeTab==='SUPERVISOR_APPLICATION'?'When students may submit new Supervisor applications.':'When Supervisors may submit new Panel recommendations.'}</p></div><PortalButton id="add-submission-window" variant="primary" size="sm" disabled={interacting||!calendarEditable} onClick={()=>openPeriodForm(null)}>Add submission window</PortalButton></div>
      <div className="period-rules"><div className="space-y-2"><div className="flex flex-wrap items-center gap-2"><h3 className="card-value">Submission rules</h3><StatusBadge tone={data.enforcement[activeTab]?'success':'warning'}>{data.enforcement[activeTab]?'Dates enforced':'Dates not enforced'}</StatusBadge></div><p className="card-description">{data.enforcement[activeTab]?'New submissions require an open window or approved extra time.':!data.periods.some(period=>period.activity===activeTab&&period.lifecycleStatus==='PUBLISHED')?'Dates are unrestricted. Publish a window to enable date restrictions.':'Dates are unrestricted until you enable date restrictions.'}</p></div><PortalButton size="sm" disabled={interacting||!calendarEditable||(!data.enforcement[activeTab]&&!data.periods.some(period=>period.activity===activeTab&&period.lifecycleStatus==='PUBLISHED'))} onClick={()=>openAction({kind:'enforcement',activity:activeTab,enabled:!data.enforcement[activeTab],noWindows:!hasRemainingWindow(activeTab)})}>{data.enforcement[activeTab]?'Turn off date restrictions':'Review and enable'}</PortalButton></div>
      {!appointmentWindows.length?<EmptyState title="No submission windows yet" description="Add a window, review its dates and programme scope, then publish it. Enable date restrictions separately when you are ready." />:<div className="period-window-table"><CoordinatorDataTable label={`${activityName(activeTab)} windows`} columns={['Window','Programmes','Opens','Closes','Status','Action']} rows={pageAppointmentWindows.map(period=>({key:period.id,cells:[
       <div id={`operational-period-${period.id}`} tabIndex={-1}><p className="card-value">{period.name}</p></div>,
       <span className="card-description">{period.programmeScope==='ALL'?'All programmes':period.programmes.join(', ')}</span>,
       <WindowDateTime value={period.opensAt}/>,<WindowDateTime value={period.closesAt}/>,
       <div className="flex flex-col items-start gap-1"><WindowScheduleStatus {...period}/>
        {!data.enforcement[activeTab]?<span className="card-description">Dates unrestricted</span>:period.effectiveStatus==='ENDED'?<span className="card-description">Extra time if approved</span>:null}
       </div>,
       <PortalButton size="sm" disabled={interacting} onClick={()=>openManaged('appointment',period.id)}>Manage window</PortalButton>,
      ]}))}/><TablePagination {...appointmentPagination} noun="windows" label="Submission windows footer" /></div>}
      <p className="period-review-note">Existing applications and recommendations remain available for approval or rejection after the submission deadline.</p>
     </section>:<section id="period-panel-MARKS" tabIndex={-1} aria-label="Marks evaluations" className="space-y-5 outline-none">
      <div><h2 className="section-heading">Marks evaluations</h2><p className="card-description mt-1">Review evaluation deadlines, timeline links and extra time for this semester.</p></div>
      <div className="period-marks-context"><div><h3 className="card-value">Evaluation setup is in Marks Entry</h3><p className="card-description mt-1">Configure evaluation dates, rubrics and evaluator roles there. Published evaluation windows control when assigned lecturers may save and submit marks.</p></div><Link className="period-text-link shrink-0" to={marksConfigurationRoute(semesterId)}>Configure evaluation periods →</Link></div>
      {!marks.length?<EmptyState title="No evaluation periods for this semester" description="Use Configure evaluation periods to prepare the first period in Marks Entry." />:<div className="period-window-table"><CoordinatorDataTable label="Marks evaluation windows" columns={['Window','Programmes','Opens','Closes','Status','Action']} rows={pageMarks.map(period=>({key:period.id,cells:[
       <div id={`marks-period-${period.id}`} tabIndex={-1}><p className="card-value">{period.name}</p><p className="card-description mt-1">{period.evaluatorRoles.map(role=>role==='SUPERVISOR'?'Supervisor':'Panel').join(', ')}</p></div>,
       <span className="card-description">{period.programmeScope==='ALL'?'All programmes':period.programmes.join(', ')}</span>,
       <WindowDateTime value={period.opensAt}/>,<WindowDateTime value={period.closesAt}/>,<WindowScheduleStatus lifecycleStatus={period.lifecycleStatus} effectiveStatus={period.effectiveStatus}/>,
       <PortalButton size="sm" disabled={interacting} onClick={()=>openManaged('marks',period.id)}>Manage window</PortalButton>,
      ]}))}/><TablePagination {...marksPagination} noun="windows" label="Evaluation windows footer" /></div>}
     </section>}
     {!managed?historyContent:null}
    </PortalCard>
   </>:null}
    {!managed && decisionDialogs}
    {managed&&managedWindow?<RecordPage title={extensionsOpen?'Extension details':managedWindow.name} subtitle={extensionsOpen?undefined:[managed.kind==='appointment'?'Submission window':'Evaluation window',semesterLabel].filter(Boolean).join(' · ')} backLabel={extensionsOpen?'Back to period':scopedGrantTaskId&&completionReturn?completionReturn.backLabel:'Back to periods & deadlines'} onBack={()=>{if(extensionsOpen){setExtensionsOpen(false);return;}if(scopedGrantTaskId&&completionReturn){completionReturn.onBack();return;}setManaged(null);setHistory(null);}} pageKey={`manage-window:${semesterId}:${managed.kind}:${managed.id}`} busy={mutationBusy||calendarBusy}>
     <div data-office-dashboard className="period-workspace space-y-5">{error?<PortalCard><div role="alert" className="space-y-3"><p>{error}</p><p className="card-description">Reload this window before making another change.</p><PortalButton onClick={()=>void refreshAll().catch(()=>{})}>Reload window</PortalButton></div></PortalCard>:loading?<p role="status" className="card-description">Refreshing window…</p>:null}<fieldset disabled={!recordReady} className="space-y-5 min-w-0"><div hidden={extensionsOpen}><PortalCard className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4"><h2 className="section-heading">Submission schedule</h2><span aria-label="Submission schedule status"><WindowScheduleStatus {...managedWindow}/></span></div>
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 sm:px-5">
       <dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-xs text-slate-500">Opens</dt><dd className="mt-1"><time dateTime={managedWindow.opensAt} className="text-sm font-medium leading-6 text-slate-900">{windowStamp(managedWindow.opensAt)}</time></dd></div><div className="border-t border-slate-200 pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0"><dt className="text-xs text-slate-500">Closes</dt><dd className="mt-1"><time dateTime={managedWindow.closesAt} className="text-sm font-medium leading-6 text-slate-900">{windowStamp(managedWindow.closesAt)}</time></dd></div></dl>
       <p className="card-description">Malaysia time (UTC+08:00)</p>
      </div>
      <dl className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]"><dt className="text-xs leading-6 text-slate-500">Programmes</dt><dd className="text-sm leading-6 text-slate-900">{managedWindow.programmeScope==='ALL'?'All programmes':managedWindow.programmes.join(', ')}</dd></dl>
      {calendarEditable&&managedAppointment?.lifecycleStatus==='PUBLISHED'?<p className="card-description">{!data?.enforcement[managedAppointment.activity]?'Date restrictions are off. Eligible users can still submit outside these dates.':managedAppointment.effectiveStatus==='ENDED'?'Submissions through this window require approved extra time.':'Date restrictions apply to new submissions.'}</p>:null}
      {recordReady&&managedMarks&&['CLOSED','PUBLISHED'].includes(managedMarks.lifecycleStatus)&&(managedMarks.lifecycleStatus==='CLOSED'||!calendarEditable)&&!canOfferMarksExtension(managedMarks.lifecycleStatus,managedMarks.id,tasks,!calendarEditable)?<p className="card-description">No unfinished tasks are eligible for individual extra time.</p>:null}
      {expiredDraft && <AlertMessage type="error" title="This window has expired." message="Edit the draft and set a future closing date and time before publishing." />}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-5">{managedAppointment?.lifecycleStatus==='DRAFT'?<><PortalButton size="sm" disabled={!calendarEditable||mutationBusy} onClick={()=>openPeriodForm(managedAppointment)}>Edit draft</PortalButton><PortalButton size="sm" variant="primary" disabled={!calendarEditable||mutationBusy||expiredDraft} onClick={()=>openAction({kind:'publish',period:managedAppointment,started:Date.parse(managedAppointment.opensAt)<=Date.now()})}>Review and publish</PortalButton></>:null}
       {managedAppointment?.lifecycleStatus==='PUBLISHED'?<PortalButton size="sm" icon={CalendarClock} disabled={!calendarEditable||mutationBusy} onClick={()=>void openExtension({name:managedAppointment.name,target:{kind:'appointment',id:managedAppointment.id,revision:managedAppointment.revision,closesAt:managedAppointment.closesAt}})}>Extend deadline</PortalButton>:null}
       {managedMarks?<div className="flex w-full flex-wrap justify-end gap-3">
        <Link className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-navy bg-brand-navy px-3 py-2 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-sm transition-colors hover:bg-brand-navy-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy/20" to={marksConfigurationRoute(semesterId,managedMarks.id)}><Settings2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0"/>Open evaluation configuration</Link>
        {scopedGrantTaskId ? scopedGrantTask
          ? <PortalButton size="sm" icon={CalendarClock} disabled={mutationBusy} onClick={()=>void openIndividualGrant(managedMarks,scopedGrantTaskId)}>Grant individual extra time</PortalButton>
          : <p className="card-description">{linkedTask?.canSubmit?'The evaluator can now submit this task.':'This task is no longer available for a late submission decision. Return to its Marks record to review its current status.'}</p>
          : canOfferMarksExtension(managedMarks.lifecycleStatus,managedMarks.id,tasks,!calendarEditable)?<PortalButton size="sm" icon={CalendarClock} disabled={mutationBusy} onClick={()=>void openExtension({name:managedMarks.name,target:{kind:'marks',id:managedMarks.id,closesAt:managedMarks.closesAt,allowEveryone:defaultMarksExtensionScope(managedMarks.lifecycleStatus,semesterStatus)==='everyone'}})}>{managedMarks.lifecycleStatus==='CLOSED'||!calendarEditable?'Grant individual extra time':'Extend deadline'}</PortalButton>:null}
       </div>:null}
      {managedAppointment?.lifecycleStatus==='PUBLISHED'?<PortalButton size="sm" icon={CalendarX} variant="dangerSolid" disabled={mutationBusy||!canFinalizeAppointmentWindow} onClick={()=>openAction({kind:'close',period:managedAppointment})}>{appointmentClosureLabel(managedAppointment)}</PortalButton>:managedAppointment&&['DRAFT','CLOSED'].includes(managedAppointment.lifecycleStatus)?<PortalButton size="sm" variant="dangerSolid" disabled={mutationBusy||!canFinalizeAppointmentWindow} onClick={()=>openAction({kind:'archive',period:managedAppointment})}>Archive window</PortalButton>:null}</div>
     </PortalCard></div>
     <PeriodExtensions key={`${managed.kind}:${managed.id}`} kind={managed.kind} periodId={managed.id} periodName={managedWindow.name} semesterLabel={semesterLabel} coverage={managedWindow.programmeScope==='ALL'?'All programmes':managedWindow.programmes.join(', ')} events={managedAppointment?.history??(managedMarks?.auditEvents??[]).map(event=>({...event,before:event.beforeValues,after:event.afterValues}))} expanded={extensionsOpen} onOpen={()=>{extensionOrigin.current={top:window.scrollY,focused:document.activeElement as HTMLElement|null};setExtensionsOpen(true);}} refreshing={loading} onChanged={refreshAll}/>
     <div hidden={extensionsOpen} className="space-y-5"><PortalCard>      <PeriodCalendarConnection key={`${managed.kind}:${managed.id}`} semesterId={semesterId} kind={managed.kind} periodId={managed.id} name={managedWindow.name} opensAt={managedWindow.opensAt} closesAt={managedWindow.closesAt} entries={entries} status={calendarStatus} editable={recordReady&&calendarEditable&&managedWindow.lifecycleStatus!=='ARCHIVED'} onRefresh={onTimelineRefresh} onInteractionChange={setCalendarBusy}/></PortalCard><PortalCard>
      <div className="[&>details]:border-t-0 [&>details>summary]:py-0 [&>details>summary]:min-h-8 [&>details>div]:pt-5 [&>details>div]:pb-0">
       <SupervisorRequestDisclosure title="History" onToggle={event=>{if(event.currentTarget.open)openHistory({kind:managed.kind,id:managed.id,name:managedWindow.name});else setHistory(null);}}>
        {historyContent}
       </SupervisorRequestDisclosure>
      </div>
     </PortalCard></div></fieldset></div>
      {decisionDialogs}
    </RecordPage>:null}
    {createOpen?<SubmissionWindowDialog title={editingPeriod?'Edit submission window':'Add submission window'} semesterLabel={semesterLabel??`Academic semester ${semesterId}`} dirty={formDirty} busy={mutationBusy} onClose={()=>setCreateOpen(false)} returnFocusId={editingPeriod?`operational-period-${editingPeriod.id}`:'add-submission-window'} footer={requestClose=><><PortalButton disabled={mutationBusy} onClick={requestClose}>Cancel</PortalButton>{formBlocked?<PortalButton disabled={mutationBusy} onClick={async()=>{try{if(editingPeriod){await refreshAll();setCreateOpen(false);}else{await onTimelineRefresh();formSubmission.current.clearBlock();setFormBlocked(false);setFormError('');setFormNotice('Calendar events refreshed. Review the selected event or choose Do not link now before creating the draft.');}}catch(failure){setFormError(errorMessage(failure));}}}>{editingPeriod?'Review latest record':'Reload calendar events'}</PortalButton>:<PortalButton form="submission-window-form" type="submit" variant="primary" isLoading={mutationBusy} disabled={!name.trim()||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(opensAt)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(closesAt)||(programmeScope==='SELECTED'&&!selectedProgrammes.length)||(!!editingPeriod&&!editReason.trim())||!!timelineEntryId&&(calendarStatus!=='ready'||!selectedCalendarEvent)}>{editingPeriod?'Save draft':'Create draft'}</PortalButton>}</>}>
      <form id="submission-window-form" className="space-y-6" onSubmit={event=>{event.preventDefault();void savePeriodForm();}}>
      <p className="card-description">{data?.enforcement[activity]?'Date restrictions are already enabled for this activity. This draft will not affect access until published. Existing requests remain reviewable.':'Save a draft, publish it, then enable date restrictions separately. Existing requests remain reviewable.'}</p>
      <fieldset className="space-y-7 min-w-0" disabled={mutationBusy||formBlocked}>
      <section aria-label="Window details" className="space-y-4"><h3 className="section-heading">Window details</h3>
      <label className="form-label block">Window name<input id="submission-window-name" className="form-control form-control-md mt-1" required value={name} onChange={event=>setName(event.target.value)}/></label>
<div className="grid gap-5 sm:grid-cols-2">
      <label className="form-label block">Activity<PortalSelect disabled={!!editingPeriod} className="form-control form-control-md mt-1" value={activity} onChange={event=>setActivity(event.target.value as OperationalActivity)}>{activities.map(code=><option key={code} value={code}>{activityName(code)}</option>)}</PortalSelect></label>
      <label className="form-label block">Programme scope<PortalSelect className="form-control form-control-md mt-1" value={programmeScope} onChange={event=>setProgrammeScope(event.target.value as 'ALL'|'SELECTED')}><option value="ALL">All programmes</option><option value="SELECTED">Selected programmes</option></PortalSelect></label>
</div>
      {programmeScope==='SELECTED'?<fieldset className="space-y-2"><legend className="form-label mb-2">Programmes</legend>{programmes.length?programmes.map(programme=><label key={programme} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={selectedProgrammes.includes(programme)} onChange={event=>setSelectedProgrammes(values=>event.target.checked?[...values,programme]:values.filter(value=>value!==programme))}/>{programme}</label>):<p>No programme choices available.</p>}</fieldset>:null}
      </section>
      {!editingPeriod?<section aria-label="Link during creation" className="space-y-4 border-t border-slate-200 pt-6"><h3 className="section-heading">Calendar event <span className="font-normal text-slate-500">(optional)</span></h3>
       {calendarStatus==='ready'?<><TimelineEventPicker id="submission-window-calendar-event" entries={linkableEntries} value={timelineEntryId} onChange={setTimelineEntryId}/>{selectedCalendarEvent?<div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3"><p className="card-description">Research Project {selectedCalendarEvent.level==='P1'?'1':'2'} · {formatMalaysiaDate(selectedCalendarEvent.deadlineStart)} – {formatMalaysiaDate(selectedCalendarEvent.deadlineEnd)}</p><EventDateImport key={`${selectedCalendarEvent.id}:${selectedCalendarEvent.deadlineStart}:${selectedCalendarEvent.deadlineEnd}`} entry={selectedCalendarEvent} opensAt={opensAt} closesAt={closesAt} onApply={dates=>{setOpensAt(dates.opensAt);setClosesAt(dates.closesAt);if(!dates.opensAt.split('T')[1])requestAnimationFrame(()=>document.getElementById('submission-opens-time')?.focus());}}/></div>:<p className="card-description">{linkableEntries.length?'Choose an unlinked event from this semester, or connect one later from Manage window.':'No unlinked events are available. Save without a link, then create a linked event from Manage window.'}</p>}</>:<p role={calendarStatus==='error'?'alert':'status'} className="card-description">{calendarStatus==='loading'?'Loading calendar events. You can create the draft without a link.':calendarStatus==='error'?'Calendar events could not be loaded. Retry below, or save without a link.':calendarStatus==='missing'?'No calendar exists for this semester. You can save a draft now and connect an event after setting up the Calendar.':'No unlinked events are available. You can create a linked event after saving the draft.'}</p>}
       {timelineEntryId&&calendarStatus!=='ready'&&!formBlocked?<PortalButton size="sm" disabled={mutationBusy} onClick={()=>setTimelineEntryId('')}>Continue without timeline link</PortalButton>:null}
       {calendarStatus==='error'||timelineEntryId&&!selectedCalendarEvent?<PortalButton size="sm" disabled={mutationBusy} onClick={()=>void Promise.resolve(onTimelineRefresh()).catch(()=>{})}>Reload calendar events</PortalButton>:null}
      </section>:null}
      <section aria-label="Submission schedule" className="space-y-4 border-t border-slate-200 pt-6"><div><h3 className="section-heading">Submission schedule</h3><p className="card-description mt-1">Malaysia time (UTC+08:00). Choose an exact time for each date.</p></div>
      {selectedCalendarEvent||editingLinkedEvents.length?<div aria-label="Linked date impact" className="flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900"><Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0"/><p className="min-w-0 [overflow-wrap:anywhere]">Saving these dates also updates the calendar event{editingLinkedEvents.length>1?'s':''}: {editingLinkedEvents.length?editingLinkedEvents.map(entry=>entry.title||entry.detail).join(', '):selectedCalendarEvent?.title||selectedCalendarEvent?.detail}.</p></div>:editingPeriod&&calendarStatus!=='ready'?<AlertMessage type="warning" title="Calendar connection not verified" message="Any linked calendar events will follow the date changes you save."/>:null}
      <div className="grid gap-6 sm:grid-cols-2"><SubmissionScheduleField id="submission-opens" label="Opens" value={opensAt} onChange={setOpensAt}/><SubmissionScheduleField id="submission-closes" label="Closes" value={closesAt} onChange={setClosesAt}/></div>

      </section>
      {editingPeriod?<label className="form-label block">Reason for change<textarea className="form-control form-control-md mt-1" required value={editReason} onChange={event=>setEditReason(event.target.value)}/></label>:null}
      </fieldset>
      {formError?<AlertMessage type="error" title={formBlocked?"Window needs review":"Window wasn’t saved"} message={formError}/>:null}
      {formNotice?<AlertMessage type="info" message={formNotice}/>:null}
      {formBlocked&&creationLinkConflict?<PortalButton size="sm" disabled={mutationBusy} onClick={()=>{setTimelineEntryId('');formSubmission.current.clearBlock();setFormBlocked(false);setCreationLinkConflict(false);setFormError('');setFormNotice('Timeline link removed. Review your details and create the draft without a link.');}}>Continue without timeline link</PortalButton>:null}
      </form>
    </SubmissionWindowDialog>:null}
  </>;
}
