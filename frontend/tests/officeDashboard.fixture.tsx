import React from 'react';
import {pickDate} from './datePickerFixture';
import {PageHeader,PortalButton} from '../src/components/PortalPrimitives';
import {createRoot,type Root} from 'react-dom/client';
import {createMemoryRouter,RouterProvider,useLocation,useNavigate} from 'react-router';
import {AdministrationDashboard} from '../src/components/AdministrationDashboard';
import {OfficeAttentionPage} from '../src/components/OfficeAttentionPage';
import {OfficeDashboardLayout,isOfficeDashboardPresentation} from '../src/components/OfficeDashboardLayout';
import {OfficePeriodsManagement} from '../src/components/OfficePeriodsManagement';
import {WorkflowReports} from '../src/components/WorkflowReports';
import {StudentLifecycleHistory} from '../src/components/StudentLifecycleSummary';
import {StudentProgressDossier} from '../src/components/StudentProgressDossier';
import {ListState} from '../src/components/ListState';
import {RecordPageProvider} from '../src/components/RecordPage';
import {TimelineManagement} from '../src/components/TimelineManagement';
import {AppLayout} from '../src/components/AppLayout';
import {NotificationsProvider} from '../src/context/NotificationsContext';
import {SIDEBAR_ITEMS} from '../src/constants/navigation';
import {routeForStudentProgress} from '../src/constants/routes';
import type {UserRole} from '../src/types';

const results:{name:string;error?:string}[]=[];
const check=(value:unknown,message:string)=>{if(!value)throw new Error(message);};
const visible=<T extends Element>(selector:string)=>[...document.querySelectorAll<T>(selector)].filter(node=>!node.closest('[hidden]'));
const text=()=>document.body.textContent||'';
const until=async(predicate:()=>unknown)=>{for(let n=0;n<300;n++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}throw new Error(`Timed out: ${text().slice(-600)}`);};
const button=(label:string)=>visible<HTMLButtonElement>('button').find(node=>node.textContent?.trim()===label)!;
const click=async(label:string)=>{check(button(label),`Missing button: ${label}`);button(label).click();await new Promise(resolve=>setTimeout(resolve,5));};
const homeEmptyOnly=new URLSearchParams(location.search).has('home-empty-only');
const scenario=async(name:string,work:()=>Promise<void>)=>{if(homeEmptyOnly&&!['attention error and empty preview keep calendar and tools available','Dashboard full attention button and category entries use the new inbox','missing document setup links directly and disappears after configuration'].includes(name))return;try{await work();results.push({name});}catch(error){results.push({name,error:String(error)});}};
const semester={id:9,label:'Semester I 2026/2027',code:'2026-2027-S1',academicSession:'2026/2027',term:'SEMESTER_I',startsOn:'2026-09-01',endsOn:'2027-02-28',lifecycleStatus:'ACTIVE',effectiveStatus:'ACTIVE',isActive:true};
const timeline={available:true,semesterId:9,session:'2026/2027',semester:semester.label,uploadedAt:'2026-10-01',levels:[{level:'P1',entries:[{id:1,level:'P1',step:1,title:'Prepare research proposal',detail:'Read-only fixture event',deadlineStart:'2026-10-01',deadlineEnd:'2026-10-20',status:'Active',targetRoles:['STUDENT'],displayOrder:1}]}]};
const unlinkedEvent=timeline.levels[0].entries[0];
const timelineWithLinks={...timeline,levels:[{level:'P1',entries:[
  unlinkedEvent,
  {...unlinkedEvent,id:2,step:2,displayOrder:2,title:'Submit supervisor appointment and research intent forms',operationalPeriodId:7},
  {...unlinkedEvent,id:3,step:3,displayOrder:3,title:'Marks entry',marksPeriodId:5},
]}]};
const base={status:'pending',statusText:'Waiting',target:'',targetModule:'PANEL_APPOINTMENTS'};
const tasks=[...Array.from({length:12},(_,i)=>({...base,id:`capacity_panel_${i}`,name:`Synthetic Lecturer ${i}`,recordType:'LECTURER_CAPACITY',recordId:`STAFF${i}`,semesterCode:semester.code,status:'critical',statusText:'Not Configured'})),{...base,id:'req1',name:'Synthetic Student',recordType:'PANEL_RECOMMENDATION',recordId:'1',waitingDays:50,waitingOn:'PROGRAMME_COORDINATOR'}, {...base,id:'task_upload',name:'Upload calendar',status:'completed',statusText:'Done'}];
const report={generatedAt:'2026-10-20T00:00:00Z',scope:{role:'OFFICE_ADMIN',programme:null},filters:{startDate:null,endDate:null,programme:null,semester:'active',availableProgrammes:['Computing'],selectedSemester:{semesterId:9,semesterCode:semester.code,semester:semester.label},availableSemesters:[]},overview:{totalRecords:23,pendingApprovals:1,averageWaitingDays:7,longestWaitingDays:7,marksCompletionRate:null,overdueMarks:0,activeTimelineEntries:1},supervisor:null,panel:null,marks:null,timeline:null,participantLifecycle:null,capacity:{semesterId:9,semesterCode:semester.code,supervisor:{NOT_CONFIGURED:12},panel:{AVAILABLE:2}},reconciliation:null,attention:Array.from({length:23},(_,i)=>({kind:i===0?'LECTURER_CAPACITY':'WAITING',recordType:i===0?'LECTURER_CAPACITY':'PANEL_RECOMMENDATION',recordId:`R${i}`,studentId:i===0?null:`S${i}`,label:`Attention record ${i}`,programme:'Computing',waitingDays:7,waitingOn:'PROGRAMME_COORDINATOR',deadlineState:null,dueAt:null,capacityState:'NOT_CONFIGURED',capacityRole:'PANEL'}))};
let missingDocuments=false;
let showEvaluation=false;
const documentSetupSummary={id:'review:documents',title:'Configure supervisor document requirements',category:'documents',responsibility:'review',urgency:'blocking',count:1,detail:'Required before students can submit applications.'};
let failSummary=false,failCalendar=false,failAttention=false,emptyAttention=false,showCalendarLinks=false,mode='overview',role='Office Staff/Admin',opened='',root:Root|null=null,router:ReturnType<typeof createMemoryRouter>|null=null;
let progressAmendments: 'none' | 'mixed' | 'transfers' = 'none';
let progressAppointments=false;
const progressRequests = (panel: boolean) => {
  const base = panel ? {targetModule:'PANEL_APPOINTMENTS',recordType:'PANEL_RECOMMENDATION'} :
    {targetModule:'SUPERVISOR_APPOINTMENTS',recordType:'SUPERVISOR_APPLICATION',researchTitle:'Fixture research'};
  const person = (name: string) => panel ? {recommendedMember:name} : {proposedSupervisor:name};
  const appointment = (name: string, status: string) => ({
    status,appointmentDate:'2026-10-01',...(panel?{panelMember:name}:{supervisor:name}),
  });
  return {
    currentRecordId:'51',
    records:[
      {...base,...person('Pending lecturer'),recordId:'51',status:'PENDING_COORDINATOR',waitingOn:'PROGRAMME_COORDINATOR',waitingDays:3,appointment:null},
      {...base,...person('Former lecturer'),recordId:'52',status:'APPROVED',waitingDays:null,
        appointment:{...appointment('Former lecturer','ENDED'),endedAt:'2026-11-03T00:00:00Z'}},
      {...base,...person('Proposed incumbent'),recordId:'53',status:'APPROVED',waitingDays:null,appointment:appointment('Appointed lecturer','ACTIVE')},
      {...base,...person('Cancelled lecturer'),recordId:'54',status:'CANCELLED_BY_OFFICE',waitingDays:null,appointment:null,cancelledAt:'2026-11-10T00:00:00Z'},
    ],
  };
};
const progressSnapshot={title:'Research fixture title',abstract:'Original abstract',programme:'Computing'};
const progressAmendment={id:41,kind:'RESEARCH',status:'PENDING_SUPERVISOR',stageLabel:'Awaiting primary supervisor',
  before:progressSnapshot,after:{...progressSnapshot,abstract:'Revised abstract'},reason:'Clarifies the research scope',updatedAt:'2026-11-21T10:00:00Z'};
const progressTransfer={...progressAmendment,id:42,kind:'TRANSFER',destinationProgramme:'Transfer fixture programme',reason:'Transfer fixture reason'};
const inboxRecords=[...tasks.filter(task=>task.id!=='task_upload'),...Array.from({length:30},(_,i)=>({...base,id:`extra_panel_${i}`,name:`Additional Student ${String(i).padStart(2,'0')}`,recordType:'PANEL_RECOMMENDATION',recordId:String(i+20),waitingDays:8,waitingOn:'PROGRAMME_COORDINATOR'}))].map(task=>({...task,programme:'Computing',category:('recordType' in task && task.recordType==='LECTURER_CAPACITY')?'capacity':'panel',responsibility:('recordType' in task && task.recordType==='LECTURER_CAPACITY')?'review':'waiting',urgency:'normal'}));
const inboxSummary=[{id:'review:capacity',title:'Review capacity settings',category:'capacity',responsibility:'review',urgency:'normal',count:12,detail:'12 Panel role entries'},{id:'waiting:panel',title:'Panel appointment requests',category:'panel',responsibility:'waiting',urgency:'normal',count:31,detail:'31 records · Waiting on Programme Coordinator'}];
const memory=new Map<string,unknown>();let calls:string[]=[];
window.fetch=async(input,init)=>{
  check(!init?.method||init.method==='GET','Only mocked reads permitted');const url=new URL(String(input),location.origin),path=url.pathname;calls.push(path);
  if(path==='/api/dashboard/tasks/')return failAttention?Response.json({detail:'Synthetic attention read failed'},{status:503}):Response.json({tasks:emptyAttention?[]:tasks});
  if(path==='/api/dashboard/attention/'){
    if(failAttention)return Response.json({detail:'Synthetic attention read failed'},{status:503});
    const p=url.searchParams;
    const sourceRows=missingDocuments?[{id:'supervisor_document_setup',name:'Configure supervisor document requirements',recordType:'SUPERVISOR_DOCUMENT_REQUIREMENTS',recordId:null,status:'critical',statusText:'Applications cannot be submitted until document requirements are configured.',category:'documents',responsibility:'review',urgency:'blocking',programme:'Faculty-wide',waitingOn:null,waitingDays:null},...(emptyAttention?[]:inboxRecords)]:emptyAttention?[]:inboxRecords;
    const evaluation={...base,id:'marks_8',recordType:'EVALUATION_TASK',recordId:'8',name:'Marks entry: Synthetic Student',category:'evaluations',responsibility:'review',urgency:'overdue',programme:'Computing',dueAt:'2026-11-20T12:00:00Z',evaluatorName:'Dr Fixture'};
    const rows=(showEvaluation?[...sourceRows,evaluation]:sourceRows).filter(row=>(!p.get('category')||row.category===p.get('category'))&&(!p.get('responsibility')||row.responsibility===p.get('responsibility'))&&(!p.get('programme')||row.programme===p.get('programme'))&&(!p.get('q')||row.name.toLowerCase().includes(p.get('q')!.toLowerCase())));
    const size=Number(p.get('size')||10),pageCount=Math.max(1,Math.ceil(rows.length/size)),page=Math.min(Number(p.get('page')||1),pageCount);
    return Response.json({results:rows.slice((page-1)*size,page*size),total:rows.length,page,pageSize:size,pageCount,summary:missingDocuments?[documentSetupSummary,...(emptyAttention?[]:inboxSummary)]:emptyAttention?[]:inboxSummary,programmes:['Computing'],categories:[{value:'evaluations',label:'Review evaluations'},{value:'documents',label:'Configure supervisor document requirements'},{value:'capacity',label:'Review capacity settings'},{value:'panel',label:'Panel appointment requests'}]});
  }
  if(path==='/api/notifications/')return Response.json([]);
  if(path==='/api/dashboard/summary/')return failSummary?Response.json({detail:'Synthetic summary read failed'},{status:503}):Response.json({pendingSupervisorRequests:2,pendingPanelApprovals:1,incompleteMarkEntries:0});
  if(path==='/api/academics/semesters/active/')return Response.json({semester});
  if(path==='/api/academics/semesters/')return Response.json([semester]);
  if(path.includes('/workload/'))return Response.json([]);
  if(path.includes('/timeline/active/'))return failCalendar?Response.json({detail:'Synthetic calendar read failed'},{status:503}):Response.json(showCalendarLinks?timelineWithLinks:timeline);
  if(path.includes('/timeline/audit-logs/'))return Response.json({logs:[]});
  if(path==='/api/academics/operational-periods/')return Response.json({enforcement:{SUPERVISOR_APPLICATION:false,PANEL_RECOMMENDATION:false},periods:[{id:7,semesterId:9,activity:'SUPERVISOR_APPLICATION',name:'Applications fixture',programmeScope:'ALL',programmes:[],opensAt:'2026-10-01T00:00:00Z',closesAt:'2026-11-01T00:00:00Z',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',revision:1}]});
  if(path==='/api/marks/periods/')return Response.json([{id:5,semesterId:9,name:'Marks fixture',effectiveStatus:'PUBLISHED',lifecycleStatus:'PUBLISHED',programmeScope:'ALL',programmes:[],evaluatorRoles:['SUPERVISOR'],opensAt:'2026-10-01T00:00:00Z',closesAt:'2026-11-01T00:00:00Z',auditEvents:[]}]);
  if(path==='/api/marks/evaluation-tasks/')return Response.json([]);
  if(path==='/api/marks/programme-options/')return Response.json(['Computing']);
  if(path==='/api/dashboard/reports/')return Response.json(report);
  if(path==='/api/dashboard/progress/UAT-UX/')return Response.json({
    generatedAt:'2026-10-20T18:00:00Z',visibility:role==='Student'?'PUBLIC':'INTERNAL',
    student:{studentId:'UAT-UX',studentName:'Progress fixture student',programme:'Computing',lifecycle:{status:'ACTIVE',effectiveAt:null,
      ...(role==='Student'?{}:{audits:[{previousStatus:'DEFERRED',newStatus:'ACTIVE',reason:'Resumed after deferment',actor:'UAT Office',createdAt:'2026-10-20T18:00:00Z'}]})},research:null},
    overview:{activeTimelineEntries:0},visibleSections:progressAppointments?['SUPERVISOR','PANEL']:progressAmendments==='none'?['TIMELINE']:['SUPERVISOR'],
    timeline:{semester:null,session:null,entries:[]},
    ...(progressAmendments==='none'?{}:{
      supervisor:{currentRecordId:null,records:[]},
      researchAmendments:progressAmendments==='mixed'?[progressAmendment,progressTransfer]:[progressTransfer],
    }),
    ...(progressAppointments?{supervisor:progressRequests(false),panel:progressRequests(true)}:{}),
  });
  throw new Error(`Unexpected read ${path}`);
};
function Host(){const location=useLocation(),navigate=useNavigate();const route=(path:string)=>{opened=path;navigate(path);};const content=<OfficeDashboardLayout enabled={isOfficeDashboardPresentation(location.pathname,role)}>
  {mode==='overview'?<AdministrationDashboard onNavigateToTab={()=>{}} onNavigateToRoute={route}/>:mode==='attention'?<OfficeAttentionPage onBack={()=>route('/dashboard')} onOpen={route}/>:mode==='periods'?<OfficePeriodsManagement onBack={()=>{}} onManageSemesters={()=>{}}/>:mode==='calendar'?<TimelineManagement onBack={()=>{}} onManageSemesters={()=>{}}/>:mode==='reports'?<WorkflowReports currentUserRole={role as any} onBack={()=>{}}/>:mode==='progress'?<StudentProgressDossier studentId="UAT-UX" currentUserRole={role as UserRole} onBack={()=>route('/dashboard')} onNavigateToRoute={route}/>:<div>Protected content</div>}
</OfficeDashboardLayout>;return mode==='overview'?<NotificationsProvider><AppLayout activeItem={SIDEBAR_ITEMS.DASHBOARD} onNavigate={()=>{}} onLogout={()=>{}} onNotificationsTrigger={()=>{}} userName="Demo Office Administrator" userRole="Office Staff/Admin" activeModal={null} setActiveModal={()=>{}}>{content}</AppLayout></NotificationsProvider>:content;}
async function mount(nextMode:string,path='/dashboard',nextRole='Office Staff/Admin'){root?.unmount();router?.dispose();root=createRoot(document.getElementById('root')!);mode=nextMode;role=nextRole;document.body.style.padding=mode==='overview'?'0':'16px';calls=[];opened='';router=createMemoryRouter([{path:'*',element:<ListState.Provider value={memory}><RecordPageProvider><Host/></RecordPageProvider></ListState.Provider>}],{initialEntries:[path]});root.render(<RouterProvider router={router}/>);await until(()=>document.getElementById('root')?.firstElementChild);await until(()=>!text().includes('Loading ')&&!text().includes('Scanning '));await new Promise(resolve=>setTimeout(resolve,30));}

await scenario('missing document setup links directly and disappears after configuration',async()=>{
  missingDocuments=true;await mount('overview');const reminder=document.querySelector<HTMLAnchorElement>('[data-office-attention="review:documents"]');check(reminder?.textContent?.includes('Configure supervisor document requirements'),'Reminder missing');check(reminder?.getAttribute('href')==='/supervisor-appointments/requirements','Reminder does not link to setup');reminder!.click();await until(()=>opened==='/supervisor-appointments/requirements');await mount('attention','/dashboard/attention?category=documents');await until(()=>document.querySelector('tbody tr'));const row=document.querySelector('tbody tr')!;check((row.textContent?.match(/Configure supervisor document requirements/g)||[]).length===1,'Setup title repeated in reason');check((row.textContent?.match(/Faculty-wide/g)||[]).length===1,'Faculty-wide repeated');check(row.textContent?.includes('No active document requirements.')&&row.textContent?.includes('Setup required'),'Setup reason unclear');check(!row.textContent?.includes('Blocking issue'),'Configuration labelled as blocking issue');await click('Open');await until(()=>opened==='/supervisor-appointments/requirements');missingDocuments=false;await mount('overview');check(!document.querySelector('[data-office-attention="review:documents"]'),'Configured documents still show a reminder');check(document.documentElement.scrollWidth<=innerWidth+1,'Attention overflowed viewport');
});
await scenario('timeline beside compact attention on wide screens, stacked attention first on phones',async()=>{await mount('overview');check(visible('[data-office-attention]').length===2,'Warnings did not group');check(text().includes('12 Panel role entries'),'Ambiguous grouped count');check(!text().includes('Done'),'Completed task remains in attention');const attention=document.querySelector('#office-needs-attention')!,calendar=document.querySelector('[aria-label="Semester Timeline"]')!,container=document.querySelector('.home-layout-container')!;const a=attention.getBoundingClientRect(),c=calendar.getBoundingClientRect();if(container.getBoundingClientRect().width>=1040)check(c.left<a.left&&Math.abs(c.top-a.top)<2,'Wide layout lost');else check(a.bottom<c.top,'Stacked attention must precede calendar');check(attention.compareDocumentPosition(calendar)&Node.DOCUMENT_POSITION_FOLLOWING,'Keyboard order changed');check(a.top<innerHeight,'Attention is below first screen');check(!document.querySelector('.office-dashboard-navigation, .office-administration-menu'),'Rejected navigation remains');});
await scenario('independent summary failure keeps attention usable and retries counts',async()=>{failSummary=true;await mount('overview');check(text().includes('Synthetic summary read failed'),'Failure missing');check(text().includes('Review capacity settings'),'Summary failure blocked attention');failSummary=false;const retry=visible<HTMLButtonElement>('button').find(node=>node.textContent?.includes('Retry counts'));check(retry,'Missing Retry');retry!.click();await until(()=>text().includes('Pending Supervisor requests'));check(!text().includes('Synthetic summary read failed'),'Retry did not recover');});
await scenario('all seven tool links retain exact destinations and waiting is separate from Office work',async()=>{await mount('overview');const links=visible<HTMLAnchorElement>('[data-office-tool]');check(links.length===7,'Tool directory incomplete');const paths=links.map(link=>link.getAttribute('href')!);for(const path of paths){await mount('overview');const link=visible<HTMLAnchorElement>('[data-office-tool]').find(link=>link.getAttribute('href')===path)!;link.click();await until(()=>opened===path);}await mount('overview');check(document.querySelector('.home-waiting')?.textContent.includes('Programme Coordinator'),'Other owner is not separated');const capacity=document.querySelector('[data-office-attention="review:capacity"]')!;check(capacity.getAttribute('href')==='/dashboard/attention?category=capacity&responsibility=review','Wrong capacity destination');check(!document.querySelector('#office-needs-attention details'),'Long nested feed remains');check(document.querySelector('#office-needs-attention')!.scrollHeight<=document.querySelector('#office-needs-attention')!.clientHeight+1,'Attention scrolls internally');});
await scenario('attention error and empty preview keep calendar and tools available',async()=>{failAttention=true;await mount('overview');check(text().includes('Synthetic attention read failed'),'Attention failure missing');check(text().includes('Prepare research proposal'),'Attention failure disabled calendar');check(visible('[data-office-tool]').length===7,'Attention failure hid tools');failAttention=false;document.querySelector<HTMLButtonElement>('#office-needs-attention button')!.click();await until(()=>text().includes('Review capacity settings'));emptyAttention=true;await mount('overview');check(text().includes('No items need attention.'),'Empty state missing');check(!document.querySelector('#office-needs-attention .home-attention-footer'),'Empty preview retains an unnecessary footer');check(!document.querySelector('#office-needs-attention .home-state'),'Generic empty state remains');check(document.querySelector('#office-needs-attention .home-attention-empty svg')?.getAttribute('aria-hidden')==='true','Empty icon should be decorative');check(visible('[data-office-tool]').length===7,'Empty preview hid tools');emptyAttention=false;});
await scenario('participant route and other roles never receive Office layout',async()=>{await mount('protected','/dashboard/participant-lifecycle');check(!document.querySelector('[data-office-dashboard]'),'Protected route wrapped');await mount('protected','/dashboard','Lecturer');check(!document.querySelector('[aria-label="Office Dashboard pages"]'),'Lecturer got Office nav');});
await scenario('period anchor selects and focuses Marks; changing activity remains possible',async()=>{failCalendar=false;await mount('periods','/dashboard/periods?semester=9#marks-period-5');await until(()=>text().includes('Marks fixture'));check(document.querySelector('button[aria-label="View Marks evaluations"]')?.getAttribute('aria-current')==='true','Anchor did not select Marks');await until(()=>document.activeElement?.id==='marks-period-5');document.querySelector<HTMLButtonElement>('button[aria-label="View Supervisor applications"]')!.click();await until(()=>document.querySelector('#period-panel-SUPERVISOR_APPLICATION'));check(document.querySelector('button[aria-label="View Supervisor applications"]')?.getAttribute('aria-current')==='true','Anchor trapped tab selection');await mount('periods','/dashboard/periods#period-panel-MARKS');await until(()=>document.querySelector('button[aria-label="View Marks evaluations"]')?.getAttribute('aria-current')==='true');await until(()=>document.activeElement?.id==='period-panel-MARKS');document.querySelector<HTMLButtonElement>('button[aria-label="View Panel recommendations"]')!.click();await until(()=>document.querySelector('#period-panel-PANEL_RECOMMENDATION'));check(document.querySelector('button[aria-label="View Panel recommendations"]')?.getAttribute('aria-current')==='true','Marks fallback trapped tab selection');});
await scenario('calendar read failure does not disable periods; invalid semester never falls back',async()=>{failCalendar=true;await mount('periods','/dashboard/periods?semester=9');check(text().includes('Synthetic calendar read failed'),'Calendar error not surfaced');check(text().includes('Applications fixture'),'Calendar failure blocked periods');await mount('periods','/dashboard/periods?semester=999');check(text().includes('requested semester is unavailable'),'Invalid semester silently fell back');check(!text().includes('Applications fixture'),'Wrong semester period controls rendered');failCalendar=false;});
await scenario('ordinary draft form has usable fields, no decision label and guarded cancel',async()=>{await mount('periods','/dashboard/periods?semester=9');await click('Add submission window');await until(()=>visible('form').length);check(!text().includes('Review decision'),'Draft form wrongly labelled decision');const input=visible<HTMLInputElement>('input').find(node=>node.closest('label')?.textContent?.includes('Window name'))!;check(input&&input.getBoundingClientRect().height>=40,'Unpadded period field');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Unsaved fixture');input.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,10));await click('Cancel');await until(()=>text().includes('Discard unsaved changes'));check(input.value==='Unsaved fixture','Cancel discarded without confirmation');await click('Keep editing');check(input.value==='Unsaved fixture','Keep editing lost draft');await click('Cancel');await click('Discard changes');});
await scenario('export is dedicated and overdue marks open the owning record',async()=>{
  memory.clear();
  await mount('overview');
  await click('Export workflow records');
  await until(()=>opened==='/dashboard/reports');
  for(const exportRole of ['Office Staff/Admin','Programme Coordinator','Lecturer']){
    await mount('reports','/dashboard/reports',exportRole);
    await until(()=>visible<HTMLButtonElement>('button').find(button=>button.textContent?.trim()==='Download XLSX'&&!button.disabled));
    check(text().includes('Export workflow records')&&text().includes(semester.label),'Export scope missing');
    check(!document.querySelector('table,[aria-label="Report sections"]'),'Report dashboard controls remain');
    check(!text().includes('Average waiting')&&!text().includes('Attention record 0'),'Report statistics or duplicate queue remain');
  }
  showEvaluation=true;
  try {
    await mount('attention','/dashboard/attention?category=evaluations');
    await until(()=>document.querySelector('tbody tr'));
    const row=document.querySelector('tbody tr')!;
    check(row.textContent?.includes('Waiting for Dr Fixture')&&row.textContent?.includes('20 Nov 2026'),'Evaluation owner or readable deadline missing');
    await click('Review marks');
    await until(()=>opened==='/marks/records/MRK-00008');
  } finally {
    showEvaluation=false;
  }
});
await scenario('preserved lifecycle typography matches original even inside Office style boundary',async()=>{root?.unmount();router?.dispose();root=createRoot(document.getElementById('root')!);const lifecycle={status:'ACTIVE',effectiveAt:null,audits:[]};root.render(<><div id="original"><StudentLifecycleHistory lifecycle={lifecycle}/></div><div data-office-dashboard><div id="preserved" data-office-preserve><StudentLifecycleHistory lifecycle={lifecycle}/></div></div></>);await until(()=>document.querySelector('#preserved h2'));const original=document.querySelector('#original h2')!,preserved=document.querySelector('#preserved h2')!;for(const prop of ['fontSize','fontWeight','lineHeight','fontFamily','textTransform','letterSpacing'] as const)check(getComputedStyle(original)[prop]===getComputedStyle(preserved)[prop],`Protected ${prop} changed`);});
await scenario('staff student progress keeps enrolment history available without expanding it above the tabs',async()=>{
  await mount('progress',routeForStudentProgress('UAT-UX'));
  await until(()=>text().includes('Progress fixture student'));
  const history=document.querySelector<HTMLDetailsElement>('#student-progress-dossier details');
  check(history?.querySelector('summary')?.textContent==='Enrolment history'&&!history?.open,'Staff history should begin collapsed');
  check(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Timeline','Timeline tab unavailable');
  check(text().includes('No active timeline')&&!text().includes('No active milestones'),'Missing timeline has a competing empty message');
  check(document.querySelector('time[datetime="2026-10-20T18:00:00Z"]')?.textContent?.includes('21 Oct 2026'),'Retrieval timestamp is not shown in Malaysia time');
  history!.querySelector('summary')!.click();
  await until(()=>history!.open);
  check(history!.innerText.includes('Resumed after deferment')&&history!.innerText.includes('UAT Office'),'Opened history lost audit evidence');
  check(document.documentElement.scrollWidth<=innerWidth+1,'Student progress overflows');
  await mount('progress',routeForStudentProgress('UAT-UX'),'Student');
  await until(()=>text().includes('Progress fixture student'));
  check(!document.querySelector('#student-progress-dossier details')&&!text().includes('Resumed after deferment'),'Staff audit appeared on the student record');
});
await scenario('Supervisor dossier shows research changes and omits programme transfer records',async()=>{
  try {
    progressAmendments='mixed';
    await mount('progress',routeForStudentProgress('UAT-UX'));
    await until(()=>text().includes('Progress fixture student'));
    const card=[...document.querySelectorAll('h2')].find(heading=>heading.textContent==='Research amendments')?.parentElement;
    check(card,'Research amendments card is missing');
    check(card!.textContent?.includes('Abstract change')&&card!.textContent.includes('Clarifies the research scope'),'Abstract amendment lost its change type or reason');
    check(card!.textContent?.split('Awaiting primary supervisor').length===2&&card!.querySelectorAll('time').length===1,'Amendment status or date is repeated');
    check(!text().includes('Transfer fixture reason')&&!text().includes('Transfer fixture programme'),'Transfer details appeared in the dossier');
    check(document.documentElement.scrollWidth<=innerWidth+1,'Research amendments overflow the viewport');
    check(!button('Open Supervisor Appointments')&&getComputedStyle(button('Open amendment record')).borderTopColor!=='rgba(0, 0, 0, 0)','Amendment did not replace the generic action as a visible button');
    await click('Open amendment record');
    check(opened==='/supervisor-appointments/research-changes/41','Amendment action did not open the exact record');
    progressAmendments='transfers';
    await mount('progress',routeForStudentProgress('UAT-UX'));
    await until(()=>text().includes('Progress fixture student'));
    check(!text().includes('Research amendments')&&!text().includes('Transfer fixture reason'),'Transfer-only data created a card');
  } finally {
    progressAmendments='none';
  }
});
await scenario('staff dossier puts real appointments before pending requests and groups history',async()=>{
  progressAppointments=true;
  try {
    for(const staffRole of ['Office Staff/Admin','Programme Coordinator','Lecturer']) {
      await mount('progress',routeForStudentProgress('UAT-UX')+'?tab=panel',staffRole);
      check(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent==='Panel', 'The dossier did not restore the tab from its return URL');
      for(const tab of ['Supervisor','Panel']) {
        await click(tab);
        check(new URLSearchParams(router!.state.location.search).get('tab')===tab.toLowerCase(),'The selected tab is missing from the dossier history entry');
        const dossier=document.querySelector<HTMLElement>('#student-progress-dossier')!;
        const visibleText=dossier.innerText;
        check(visibleText.includes('Appointed lecturer')&&visibleText.indexOf('Appointed lecturer')<visibleText.indexOf('Pending lecturer'),`${staffRole} ${tab}: active appointment did not precede pending work`);
        check(!visibleText.includes('Former lecturer')&&!visibleText.includes('Cancelled lecturer'),`${staffRole} ${tab}: earlier records are visible before opening History`);
        const summary=[...dossier.querySelectorAll('summary')].find(node=>node.textContent?.includes('History (2)'));
        check(summary&&!summary!.parentElement!.hasAttribute('open'),`${staffRole} ${tab}: grouped History is missing or open`);
        summary!.click();
        const history=summary!.parentElement!.innerText;
        check(history.includes('Former lecturer')&&history.includes('Cancelled lecturer')&&history.indexOf('Cancelled lecturer')<history.indexOf('Former lecturer'),`${staffRole} ${tab}: history is incomplete or out of order`);
      }
    }
  } finally {
    progressAppointments=false;
  }
});
await scenario('Calendar Entries stacks dates and keeps window management in the linked editor',async()=>{
  showCalendarLinks=true;
  try {
    await mount('calendar','/dashboard/timeline?semester=9');
    await click('Entries');
    const table=visible<HTMLTableElement>('table[aria-label="Timeline entries"]')[0];
    const rows=[...table.tBodies[0].rows];
    check([...table.tHead!.rows[0].cells].map(cell=>cell.textContent).join(',')==='Event,Category,Schedule,Audience,Status,Action','Schedule did not replace the separate date columns');
    check(!table.querySelector('tbody a'),'Window management still appears in the table');
    const schedule=rows[0].cells[2];
    const [starts,ends]=schedule.querySelectorAll('dd');
    check([...schedule.querySelectorAll('dt')].map(node=>node.textContent).join(',')==='Starts,Ends','Date labels are missing');
    check(starts.textContent==='01 Oct 2026'&&ends.textContent==='20 Oct 2026','Schedule lost a date');
    check(starts.getBoundingClientRect().bottom<=ends.getBoundingClientRect().top,'Start and end dates are not stacked');
    if (innerWidth>=1024) {
      const columns=table.tHead!.rows[0].cells;
      check(columns[0].getBoundingClientRect().width>columns[4].getBoundingClientRect().width*1.5,'Event title still competes with status for width');
      check(getComputedStyle(rows[0].cells[1]).paddingInlineEnd==='22px','Category needs a wider gutter before Schedule');
      check(getComputedStyle(schedule).paddingInlineStart==='16px'&&getComputedStyle(schedule).paddingInlineEnd==='16px','The schedule gutter is too narrow');
      check([starts,ends].every(date=>getComputedStyle(date).whiteSpace==='nowrap'&&date.scrollWidth<=date.clientWidth+1),'Schedule dates wrap or overflow');
      const actions=rows[1].cells[5];
      const actionRow=actions.querySelector('.timeline-entry-actions')!;
      const editButton=actionRow.querySelector('button')!;
      const deleteButton=actions.querySelector('button[aria-label^="Delete"]')!;
      const actionHeading=document.createRange();
      actionHeading.selectNodeContents(columns[5]);
      const leftEdge=editButton.getBoundingClientRect().left;
      check(Math.abs(leftEdge-actionRow.getBoundingClientRect().left)<=1,'The action buttons do not start at the left edge of the column');
      check(Math.abs(leftEdge-actionHeading.getBoundingClientRect().left)<=1,'The Action header does not line up with the buttons');
      check(deleteButton.getBoundingClientRect().right<=actionRow.getBoundingClientRect().right+1,'The action buttons overflow the column');
    }
    check(document.documentElement.scrollWidth<=innerWidth+1,'Entries cause page-level overflow');
    for (const [title,anchor] of [['Submit supervisor appointment','operational-period-7'],['Marks entry','marks-period-5']]) {
      const row=rows.find(item=>item.textContent?.includes(title))!;
      row.querySelector<HTMLButtonElement>('.timeline-entry-actions button')!.click();
      await until(()=>document.querySelector('dialog[open] a'));
      const link=document.querySelector<HTMLAnchorElement>('dialog[open] a')!;
      check(link.textContent==='Manage window'&&link.getAttribute('href')===`/dashboard/periods?semester=9&manage=window#${anchor}`,'The editor lost the linked window destination');
      await click('Cancel');
      await until(()=>!document.querySelector('dialog[open]'));
    }
  } finally {showCalendarLinks=false;}
});
await scenario('calendar extends an event in its editor without operational controls or viewport overflow',async()=>{
  await mount('calendar','/dashboard/timeline?semester=9');
  check(!text().includes('Add submission window'),'Operational controls still embedded');
  await click('Entries');
  await until(()=>visible('tbody tr').some(row=>row.textContent?.includes('Prepare research proposal')));
  await click('Edit event');
  await until(()=>document.querySelector('dialog[open] #edit-timeline-end'));
  await pickDate('edit-timeline-end','2026-10-21');
  const reason=()=>document.querySelector<HTMLTextAreaElement>('dialog[open] textarea[required]');
  await until(reason);
  check(reason()?.closest('label')?.textContent?.includes('Reason for extension'),'Later end date did not request an extension reason');
  check(button('Save Changes')?.disabled,'Extension can be saved without a reason');
  check(document.documentElement.scrollWidth<=innerWidth+1,'Whole page overflows viewport');
  await mount('overview');
});
await scenario('Office headings and action buttons inherit shared system typography',async()=>{root?.unmount();router?.dispose();root=createRoot(document.getElementById('root')!);const sample=<><PageHeader title="Sample dashboard"/><h2 className="section-heading">Section</h2><PortalButton>Sample action</PortalButton><p className="data-th">Column</p><label className="form-label">Field</label></>;root.render(<><div id="system-sample">{sample}</div><div data-office-dashboard><div id="office-sample" className="office-home">{sample}</div></div></>);await until(()=>document.querySelector('#office-sample button'));for(const selector of ['h1','h2','button','.data-th','.form-label'])for(const prop of ['fontSize','fontWeight','lineHeight','fontFamily','textTransform','letterSpacing'] as const)check(getComputedStyle(document.querySelector(`#system-sample ${selector}`)!)[prop]===getComputedStyle(document.querySelector(`#office-sample ${selector}`)!)[prop],`Office ${selector} ${prop} differs from system`);});
await scenario('Dashboard full attention button and category entries use the new inbox',async()=>{
  await mount('overview');await click('View all attention');await until(()=>opened==='/dashboard/attention?view=all');
  await mount('overview');document.querySelector<HTMLAnchorElement>('[data-office-attention="review:capacity"]')!.click();await until(()=>opened==='/dashboard/attention?category=capacity&responsibility=review');
  check(!text().includes('Grouped from the current preview'),'Misleading preview copy remains');
});
await scenario('attention pages beyond twenty and returns to the same filtered page',async()=>{
  memory.clear();const path='/dashboard/attention?category=panel&responsibility=waiting&page=3';
  await mount('attention',path);await until(()=>document.querySelector('tbody tr'));
  const scope=document.querySelector<HTMLDetailsElement>('#office-attention-workspace details')!;
  check(!scope.open&&scope.querySelector('summary')?.textContent==='What appears here?','Attention scope is not collapsed by default');
  scope.querySelector('summary')!.click();await until(()=>scope.open);
  check(scope.querySelectorAll('li').length===3&&scope.textContent?.includes('five calendar days'),'Attention scope rules missing');
  const waitingRow=document.querySelector('tbody tr')!;
  check(waitingRow.children[2].querySelector('p')?.textContent==='Waiting on Programme Coordinator for 8 days','Waiting stage and age are not presented together');
  check(!waitingRow.textContent?.includes('Awaiting review')&&!waitingRow.textContent?.includes('Waiting on others'),'Waiting state repeats across columns');
  check(visible('tbody tr').length===10,'Inbox page is unbounded');check(text().includes('31 attention records'),'Full total missing');
  const first=document.querySelector('tbody tr')!.textContent!;await click('Open');await until(()=>opened.startsWith('/panel-appointments/records/recommendation-'));
  await mount('attention',path);await until(()=>document.querySelector('tbody tr')?.textContent===first);
  await click('Next');await until(()=>visible('tbody tr').length===1);check(router!.state.location.search.includes('page=4'),'Page not encoded in URL');
  check(document.documentElement.scrollWidth<=innerWidth+1,'Attention page overflows phone viewport');
});
await scenario('attention filters reset paging and remembered filters survive remount',async()=>{
  await mount('attention','/dashboard/attention?category=panel&page=3');await until(()=>document.querySelector('tbody tr'));
  const select=[...document.querySelectorAll<HTMLLabelElement>('label')].find(label=>label.textContent?.startsWith('Category'))!.querySelector('select')!;
  select.value='capacity';select.dispatchEvent(new Event('change',{bubbles:true}));
  await until(()=>router!.state.location.search.includes('category=capacity')&&!router!.state.location.search.includes('page='));
  await until(()=>text().includes('12 attention records'));await mount('attention','/dashboard/attention');await until(()=>text().includes('12 attention records'));
  const input=document.querySelector<HTMLInputElement>('input[type="search"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'nonexistent fixture');input.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>text().includes('No matching attention records'));await click('Clear filters');await until(()=>text().includes('43 attention records'));
  const beforeSearch=calls.filter(path=>path==='/api/dashboard/attention/').length;
  for(const value of ['A','Add','Additional']){
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  await until(()=>text().includes('30 attention records'));
  check(calls.filter(path=>path==='/api/dashboard/attention/').length===beforeSearch+1,'Search did not debounce full attention reads');
});
await scenario('attention error retry and empty results use shared states',async()=>{
  failAttention=true;await mount('attention','/dashboard/attention?view=all');await until(()=>text().includes('Synthetic attention read failed'));
  failAttention=false;const retry=visible<HTMLButtonElement>('button').find(node=>node.textContent?.includes('Retry'))!;check(retry,'Attention retry missing');retry.click();await until(()=>document.querySelector('tbody tr'));
  emptyAttention=true;await mount('attention','/dashboard/attention?view=all');await until(()=>text().includes('No records need attention'));check(!document.querySelector('tbody tr'),'Stale records shown as empty');emptyAttention=false;
});
if(homeEmptyOnly)emptyAttention=true;
await mount('overview');
parent.postMessage({type:'office-dashboard-ux-results',results,width:innerWidth},location.origin);
