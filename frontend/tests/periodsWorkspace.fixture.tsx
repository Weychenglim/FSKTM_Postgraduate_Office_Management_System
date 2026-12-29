import { pickDate, pickTime, pickDateTime, requiredPickerValue } from './datePickerFixture';
import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {createMemoryRouter,RouterProvider,useLocation} from 'react-router';
import {OfficePeriodsManagement} from '../src/components/OfficePeriodsManagement';
import {OfficeSemesterHistoryDialog} from '../src/components/OfficeSemesterHistoryDialog';
import {OfficeDashboardLayout} from '../src/components/OfficeDashboardLayout';
import {MarkEntryPeriodConfig} from '../src/components/MarkEntryPeriodConfig';
import {PROGRAMME_OPTIONS} from '../src/constants/programmes';
import type {OperationalPeriod} from '../src/types/operationalPeriods';
import type {SemesterTimelineEntry} from '../src/types/timeline';

const results:{name:string;error?:string}[]=[];
let extensionRows:any[]=[];
const check=(value:unknown,message:string)=>{if(!value)throw new Error(message);};
const visible=(node:Element)=>!node.closest('[hidden]');
const text=()=>[...document.querySelectorAll('h1,h2,h3,p,button,label,td,a')].filter(visible).map(node=>node.textContent).join(' ');
const until=async(predicate:()=>unknown)=>{for(let i=0;i<400;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}throw new Error(`Timed out: ${text().slice(-900)}`);};
const buttons=()=>[...document.querySelectorAll<HTMLButtonElement>('button')].filter(visible);
const click=async(label:string)=>{const matches=buttons().filter(node=>node.textContent?.trim()===label||node.getAttribute('aria-label')===label);const node=matches.find(node=>node.closest('dialog[open]'))??matches[0];check(node,`Missing ${label}`);node!.click();await new Promise(resolve=>setTimeout(resolve,20));};
const choose=async(id:string,label:string)=>{if(document.getElementById(id)!.getAttribute('aria-expanded')!=='true')document.getElementById(id)!.click();await until(()=>document.querySelector('[role="listbox"]'));const option=[...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node=>node.textContent?.trim().startsWith(label));check(option,`Missing ${label}`);option!.click();await new Promise(resolve=>setTimeout(resolve,20));};
const input=(node:HTMLInputElement|HTMLTextAreaElement,value:string)=>{Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));};
const dialogSize=(dialog:HTMLDialogElement)=>{const {width,height}=dialog.getBoundingClientRect();return `${width} × ${height}`;};
const fillSchedule=async(opens:string,closes:string)=>{
 for(const [id,value] of [['submission-opens-date',opens.split('T')[0]],['submission-opens-time',opens.split('T')[1]],['submission-closes-date',closes.split('T')[0]],['submission-closes-time',closes.split('T')[1]]]){await (id.endsWith('-date')?pickDate:pickTime)(id,value);}
};
const scenario=async(name:string,work:()=>Promise<void>)=>{try{await work();results.push({name});}catch(error){results.push({name,error:String(error)});}};
const semester={id:9,label:'Semester I 2026/2027',code:'2026-S1',startsOn:'2026-09-01',endsOn:'2027-02-28',lifecycleStatus:'ACTIVE',effectiveStatus:'ACTIVE',isActive:true};
const semesters=[semester,{...semester,id:8,label:'Semester II 2025/2026',code:'2025-S2',lifecycleStatus:'CLOSED',effectiveStatus:'CLOSED',isActive:false},{...semester,id:10,label:'Semester II 2026/2027',code:'2026-S2',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',isActive:false}];
const pastSemesters = Array.from({length:30},(_, index) => {
 const year = 2024 - Math.floor(index / 3);
 const term = ['SEMESTER_II','SEMESTER_I','SPECIAL'][index % 3];
 const name = ['Semester II','Semester I','Special Semester'][index % 3];
 const month = [8,5,2][index % 3];
 const day = String(month).padStart(2,'0');
 return {...semester,id:100+index,academicSession:`${year}/${year+1}`,term,label:`${name} ${year}/${year+1}`,
  startsOn:`${year}-${day}-01`,endsOn:`${year}-${day}-28`,lifecycleStatus:'CLOSED',effectiveStatus:'CLOSED',isActive:false};
});
let academicRows = semesters;
const base:OperationalPeriod={id:1,semesterId:9,activity:'SUPERVISOR_APPLICATION',name:'Main Supervisor intake',programmeScope:'SELECTED',programmes:[PROGRAMME_OPTIONS[0]],opensAt:'2026-10-01T00:00:00Z',closesAt:'2026-10-20T09:00:00Z',lifecycleStatus:'PUBLISHED',effectiveStatus:'ENDED',revision:1,history:[]};
const marksBase={id:4,assessment:'P1',name:'Semester evaluation',semesterId:9,semesterCode:'2026-S1',semester:semester.label,rubricId:1,rubricName:'Standard rubric',programmeScope:'ALL',programmes:[],evaluatorRoles:['SUPERVISOR','PANEL'],opensAt:'2026-10-01T00:00:00Z',closesAt:'2026-10-20T09:00:00Z',isOpen:true,lifecycleStatus:'PUBLISHED',effectiveStatus:'OPEN',taskTotals:{total:2,submitted:0,draft:0,pending:2},auditEvents:[]};
const entry:SemesterTimelineEntry={id:12,level:'P1',step:1,title:'Existing calendar event',detail:'A semester milestone',action:'Student',deadlineStart:'2026-10-01',deadlineEnd:'2026-10-20',targetRoles:['STUDENT'],status:'Upcoming',displayOrder:1,weekLabel:''};
let periods:OperationalPeriod[]=[],enforcement={SUPERVISOR_APPLICATION:false,PANEL_RECOMMENDATION:false},entries:SemesterTimelineEntry[]=[],hasTimeline=true,calendarFailure=false,failAfterWrite=false,writes:{path:string;body:any;method:string}[]=[],root:Root|null=null,router:ReturnType<typeof createMemoryRouter>|null=null;
let marksPeriods:any[]=[],periodFailure=false,failPeriodAfterWrite=false,holdMarksDetail=false,releaseMarksDetail:(()=>void)|null=null,holdMarksWrite=false,releaseMarksWrite:(()=>void)|null=null,failCreationLink=false,holdWindowWrite=false,releaseWindowWrite:(()=>void)|null=null;
let candidateReads=0, candidateReadFailure=false, candidateCount=1;
window.fetch=async(inputValue,init)=>{
 const url=new URL(String(inputValue),location.origin),path=url.pathname;
 if(init?.method&&init.method!=='GET'){
  const body=JSON.parse(String(init.body||'{}'));writes.push({path,body,method:init.method});
  if(path==='/api/marks/completion-windows/')return Response.json({windows:[]},{status:201});
  if(path==='/api/academics/operational-periods/1/exceptions/')return Response.json({exceptions:[]},{status:201});
  if(path.endsWith('/operational-periods/enforcement/')){enforcement={...enforcement,[body.activity]:body.enabled};return Response.json({enforcement});}
  if(path==='/api/academics/operational-periods/'){if(holdWindowWrite)await new Promise<void>(resolve=>{releaseWindowWrite=resolve;});if(failCreationLink&&body.timelineEntryId){entries=entries.map(entry=>entry.id===body.timelineEntryId?{...entry,operationalPeriodId:99}:entry);return Response.json({error:'Selected event is already linked'},{status:409});}const saved={...base,...body,id:3,lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT'};periods.push(saved);if(body.timelineEntryId)entries=entries.map(entry=>entry.id===body.timelineEntryId?{...entry,operationalPeriodId:saved.id}:entry);return Response.json(saved,{status:201});}
  const periodEdit=path.match(/^\/api\/academics\/operational-periods\/(\d+)\/$/);if(periodEdit&&init.method==='PATCH'){periods=periods.map(period=>period.id===Number(periodEdit[1])?{...period,...body,revision:period.revision+1}:period);return Response.json(periods.find(period=>period.id===Number(periodEdit[1])));}
  if(path.endsWith('/publish/')){const id=Number(path.split('/').at(-3));periods=periods.map(row=>row.id===id?{...row,lifecycleStatus:'PUBLISHED',effectiveStatus:'UPCOMING',revision:row.revision+1}:row);if(failPeriodAfterWrite)periodFailure=true;return Response.json(periods.find(row=>row.id===id));}
  if(path==='/api/dashboard/timeline/entries/'){const saved={...entry,...body,id:13};entries.push(saved);if(failAfterWrite)calendarFailure=true;return Response.json(saved,{status:201});}
  if(path==='/api/dashboard/timeline/entries/12/'){entries=entries.map(row=>row.id===12?{...row,...body}:row);return Response.json(entries[0]);}
  const marksWrite=path.match(/^\/api\/marks\/periods\/(\d+)\/$/);if(marksWrite){if(holdMarksWrite)await new Promise<void>(resolve=>{releaseMarksWrite=resolve;});marksPeriods=marksPeriods.map(row=>row.id===Number(marksWrite[1])?{...row,...body}:row);return Response.json(marksPeriods.find(row=>row.id===Number(marksWrite[1])));}
  throw new Error(`Unexpected write ${path}`);
 }
 if(path==='/api/academics/semesters/')return Response.json(academicRows);
 if(path==='/api/academics/operational-periods/')return periodFailure?Response.json({error:'Synthetic period read failed'},{status:503}):Response.json({periods:periods.filter(row=>row.semesterId===Number(url.searchParams.get('semesterId'))),enforcement});
 if(path.includes('/exception-candidates/')){
  candidateReads++;
  if(candidateReadFailure)return Response.json({error:'Synthetic eligibility read failed'},{status:503});
  return Response.json({candidates:Array.from({length:candidateCount},(_,index)=>({studentId:index+11,participantId:index+101,
   studentName:`Eligible Student ${index+1}`,matricNo:`AP${String(index+1).padStart(3,'0')}`,programme:PROGRAMME_OPTIONS[0],participantName:`Eligible Lecturer ${index+1}`}))});
 }
 if(path.includes('/exceptions/'))return Response.json({exceptions:[]});
 if(/^\/api\/marks\/periods\/\d+\/completion-windows\/$/.test(path))return Response.json({windows:extensionRows});
 if(path==='/api/dashboard/timeline/active/')return calendarFailure?Response.json({error:'Synthetic calendar unavailable'},{status:503}):Response.json({available:hasTimeline,semesterId:9,levels:[{level:'P1',entries}]});
 if(path==='/api/marks/periods/')return Response.json(marksPeriods);
 const match=path.match(/^\/api\/marks\/periods\/(\d+)\/$/);if(match){if(holdMarksDetail)await new Promise<void>(resolve=>{releaseMarksDetail=resolve;});return Response.json(marksPeriods.find(row=>row.id===Number(match[1])));}
 if(path==='/api/marks/evaluation-tasks/')return Response.json([
  {taskId:44,periodId:6,studentId:'S044',studentName:'Synthetic Student',panelMember:'Synthetic Lecturer',status:'PENDING',canGrantCompletionWindow:true,evaluatorRole:'PANEL',periodEffectiveStatus:'CLOSED',canSubmit:writes.some(write=>write.path==='/api/marks/completion-windows/')},
  {taskId:45,periodId:6,studentId:'S045',studentName:'Another Student',panelMember:'Another Lecturer',status:'PENDING',canGrantCompletionWindow:true,evaluatorRole:'PANEL',periodEffectiveStatus:'CLOSED',canSubmit:false},
 ]);
 if(path==='/api/marks/programme-options/')return Response.json(PROGRAMME_OPTIONS);
 if(path==='/api/marks/rubrics/')return Response.json([{id:1,name:'Standard rubric',isActive:true,isReady:true,allowedEvaluatorRoles:['SUPERVISOR','PANEL'],components:[]}]);
 throw new Error(`Unexpected read ${path}`);
};
function MarksContext(){const location=useLocation();return <MarkEntryPeriodConfig contextSearch={location.search} onBack={()=>{}} onManageSemesters={()=>{}}/>;}
const mount=async(path='/dashboard/periods?semester=9',options:{empty?:boolean;missing?:boolean;closed?:boolean;draft?:boolean;draftMarks?:boolean;many?:boolean;linked?:boolean;linkedMarks?:boolean;enforced?:boolean;appointment?:Pick<OperationalPeriod,'activity'|'effectiveStatus'> & Partial<OperationalPeriod>;marksExpired?:boolean}={})=>{
 root?.unmount();router?.dispose();document.getElementById('root')!.innerHTML='';
 candidateReads=0;candidateReadFailure=false;candidateCount=1;
 periods=options.empty?[]:[{...base,...(options.draft?{lifecycleStatus:'DRAFT' as const,effectiveStatus:'DRAFT'}:{})},...(options.closed?[{...base,id:8,semesterId:8,lifecycleStatus:'CLOSED' as const,effectiveStatus:'CLOSED'}]:[])];enforcement={SUPERVISOR_APPLICATION:!!options.enforced,PANEL_RECOMMENDATION:false};entries=options.many?Array.from({length:80},(_,index)=>({...entry,id:12+index,title:`Semester event ${index+1}`})):[{...entry,...(options.linked?{operationalPeriodId:1}:options.linkedMarks?{marksPeriodId:4}:{})}];hasTimeline=!options.missing;calendarFailure=false;failAfterWrite=false;periodFailure=false;failPeriodAfterWrite=false;holdMarksDetail=false;releaseMarksDetail=null;holdMarksWrite=false;releaseMarksWrite=null;failCreationLink=false;holdWindowWrite=false;releaseWindowWrite=null;writes=[];
 if(options.appointment){
  periods[0]={...base,...options.appointment};
  enforcement[options.appointment.activity]=!!options.enforced;
 }
 marksPeriods=[{...marksBase,...(options.draftMarks?{lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT'}:{})},{...marksBase,id:5,name:'Other semester evaluation',semesterId:10},...(options.closed?[{...marksBase,id:6,name:'Closed semester evaluation',semesterId:8,lifecycleStatus:'CLOSED',effectiveStatus:'CLOSED'}]:[])];
 if(options.marksExpired) marksPeriods[0]={...marksBase,effectiveStatus:'CLOSED',isOpen:false};
 root=createRoot(document.getElementById('root')!);router=createMemoryRouter([{path:'/dashboard/periods',element:<OfficeDashboardLayout enabled><OfficePeriodsManagement onBack={()=>{}} onManageSemesters={()=>{}}/></OfficeDashboardLayout>},{path:'/marks/config',element:<MarksContext/>}],{initialEntries:[path]});root.render(<RouterProvider router={router}/>);await until(()=>document.querySelector('h1'));await until(()=>!text().includes('Loading submission windows')&&!text().includes('Loading academic semesters')&&!text().includes('Loading evaluation periods'));
};
const preview=new URL(parent.location.href).searchParams.get('preview');
const semesterControl = () => document.getElementById('period-academic-semester')!;
const currentSemester = () => document.querySelector<HTMLSelectElement>('[aria-label="Academic semester selection"] select')?.value;
const loadHistoryFixture = () => {
 academicRows=[semesters[0],{...semesters[1],academicSession:'2025/2026',term:'SEMESTER_II',startsOn:'2026-03-01',endsOn:'2026-08-01'},
  {...semesters[2],startsOn:'2027-03-01',endsOn:'2027-08-01'},
  {...semesters[2],id:11,label:'Special Semester 2027/2028',startsOn:'2027-09-01',endsOn:'2027-10-01'},...pastSemesters];
};
if(preview==='semester-dropdown'||preview==='semester-history'){
 loadHistoryFixture();
 await mount('/dashboard/periods');
 if(preview==='semester-dropdown')semesterControl().click();
 else await click('View past semesters');
}else if(!preview){
await scenario('semester history stays compact, filters, paginates and restores routes and focus',async()=>{
 root=createRoot(document.getElementById('root')!);
 root.render(<OfficeSemesterHistoryDialog semesters={[]} selectedId={null} onClose={()=>{}} onSelect={()=>{}}/>);
 await until(()=>document.querySelector('dialog[open] [role="status"] h3')?.textContent==='No past semesters are available.');
 check(!document.querySelector('dialog[open] [aria-label*="pagination"]')&&!text().includes('Select a previous semester to review.'),'Empty history offered unavailable navigation');
 loadHistoryFixture();
 try {
  await mount('/dashboard/periods');
  await until(()=>currentSemester()==='9');
  semesterControl().focus();
  semesterControl().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
  await until(()=>document.querySelectorAll('[role="option"]').length===4);
  check(document.querySelector('[role="listbox"]')?.textContent?.includes('Upcoming'),'Missing option groups');
  semesterControl().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  const historyButton=buttons().find(node=>node.textContent==='View past semesters')!;
  historyButton.focus();await click('View past semesters');
  const historyDialog=()=>document.querySelector<HTMLDialogElement>('dialog[open]')!;
  await until(()=>historyDialog()?.textContent?.includes('Showing 1–10 of 31'));
  check(historyDialog().scrollWidth<=historyDialog().clientWidth+1,'History dialog overflows horizontally');
  await click('Next');await until(()=>historyDialog()?.textContent?.includes('Showing 11–20 of 31'));
  const filter=historyDialog().querySelector<HTMLSelectElement>('select')!;
  filter.value='2024/2025';filter.dispatchEvent(new Event('change',{bubbles:true}));
  await until(()=>historyDialog()?.textContent?.includes('Showing 1–3 of 3'));
  check(!historyDialog().querySelector('button:disabled'),'Unneeded pagination buttons remain');
  const first=historyDialog().querySelector<HTMLButtonElement>('li button')!;
  first.focus(); first.click();
  await until(()=>currentSemester()==='100' && text().includes('This semester is closed.'));
  check(router!.state.location.search.includes('semester=100'),'History selection missing from address');
  await click('Return to current semester');await until(()=>currentSemester()==='9');
  await router!.navigate(-1);await until(()=>currentSemester()==='100');
  await router!.navigate(1);await until(()=>currentSemester()==='9');
  await mount('/dashboard/periods?semester=101');await until(()=>currentSemester()==='101');
  semesterControl().click();await until(()=>document.querySelectorAll('[role="option"]').length===5);
  check(!document.querySelector('[role="listbox"]')?.textContent?.includes('Semester II 2024/2025'),'Visited semester leaked into the picker');
  semesterControl().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  const restore=buttons().find(node=>node.textContent==='View past semesters')!;
  restore.focus();await click('View past semesters');
  historyDialog().dispatchEvent(new Event('cancel',{cancelable:true}));
  await until(()=>!historyDialog()&&document.activeElement===restore);
  check(currentSemester()==='101','Cancelling changed the semester');
 } finally {academicRows=semesters;}
});
await scenario('expired and empty semester contexts use safe defaults and notices',async()=>{
 const old={...pastSemesters[0],id:15,lifecycleStatus:'ACTIVE',effectiveStatus:'EXPIRED'};
 try {
  academicRows=[old,semesters[2]];
  await mount('/dashboard/periods');await until(()=>currentSemester()==='10');
  await mount('/dashboard/periods?semester=15');await until(()=>text().includes('This semester has ended.'));
  check(!buttons().some(button=>button.textContent==='Return to current semester'),'Expired semester was treated as current');
  check((document.getElementById('add-submission-window') as HTMLButtonElement).disabled,'Expired semester can create a window');
  academicRows=[];
  await mount('/dashboard/periods');await until(()=>text().includes('No operational semesters'));
  check((semesterControl() as HTMLButtonElement).disabled,'Empty dropdown remains enabled');
 } finally {academicRows=semesters;}
});
await scenario('overview replaces tabs and explains actual submission rules',async()=>{
 await mount();await until(()=>document.querySelector('[aria-label="Submission activity overview"]'));
 check(!document.querySelector('[role="tablist"]'),'Button tabs remain');check(document.querySelectorAll('[aria-label="Submission activity overview"] tbody tr').length===3,'Need all three activities');
 check([...document.querySelectorAll('[aria-label="Supervisor applications windows"] th')].map(node=>node.textContent).join('|')==='Window|Programmes|Opens|Closes|Status|Action','Window and programme hierarchy unclear');check(document.querySelector('.period-rules')!.querySelectorAll('p').length===1,'Rules repeat hints');check(!document.querySelector('[id="operational-period-1"]')?.textContent?.includes('Timeline:'),'Timeline summary crowds window name');check(!document.querySelector('.office-tool-context'),'Semester selection is still a card');check(text().includes('Dates are unrestricted'),'Disabled rules unclear');check(text().includes('approval or rejection after'),'Pending decisions not explained');
 await click('View Marks evaluations');await until(()=>document.querySelector('#period-panel-MARKS'));
 check(!buttons().some(node=>node.textContent?.trim()==='Add submission window'),'Appointment action leaked into Marks');
 check(document.querySelector<HTMLAnchorElement>('a[href="/marks/config?semester=9"]'),'Marks loses selected semester');check(document.documentElement.scrollWidth<=innerWidth+1,'Page overflows');
});
await scenario('restriction confirmation lists gaps and requires acknowledgement and reason',async()=>{
 await mount('/dashboard/periods?semester=9',{appointment:{activity:'SUPERVISOR_APPLICATION',effectiveStatus:'ENDED',closesAt:new Date(Date.now()-60000).toISOString()}});
 await click('Review and enable');await until(()=>document.querySelector('dialog[open]'));
 check(text().includes('No open or upcoming windows'),'Missing expired windows warning');
 check(text().includes('No published window. New submissions will be blocked.'),'Coverage gaps hidden');
 const confirm=buttons().find(node=>node.textContent?.trim()==='Confirm change')!;check(confirm.disabled,'Restriction enabled without review');
 const reason=document.querySelector<HTMLTextAreaElement>('dialog textarea')!;input(reason,'Reviewed programme coverage');await new Promise(resolve=>setTimeout(resolve,20));check(confirm.disabled,'Reason bypassed acknowledgement');
 document.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Confirm change');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
 check(writes[0].body.enabled===true&&writes[0].body.reason==='Reviewed programme coverage','Existing enforcement contract changed');check(writes[0].body.confirmNoWindows===true,'Missing acknowledgement');await until(()=>text().includes('Dates enforced'));
});
await scenario('empty state and draft form make publication separate from restrictions',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});check(text().includes('No submission windows yet'),'Missing setup guidance');await click('Add submission window');await until(()=>document.querySelector('dialog[open]'));
 check(!document.querySelector('[data-record-page]'),'Small creation form still replaces the page');check(document.querySelector('dialog')!.scrollWidth<=document.querySelector('dialog')!.clientWidth+1,'Modal overflows horizontally');check(text().includes('enable date restrictions separately'),'Draft consequence missing');
 const form=document.querySelector<HTMLFormElement>('dialog[open] form')!;input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'New intake');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');await new Promise(resolve=>setTimeout(resolve,20));await click('Create draft');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
 check(writes[0].body.opensAt==='2026-10-01T00:00:00.000Z','Malaysia time changed');check(!enforcement.SUPERVISOR_APPLICATION,'Creating a draft enabled restrictions');await until(()=>document.activeElement?.id==='add-submission-window');
});
await scenario('window management keeps dates timeline and audited history together',async()=>{
 await mount();await click('Manage window');await until(()=>document.querySelector('[data-record-page]'));
 check(text().includes('Main Supervisor intake'),'Window identity lost');
 check(text().includes('Date restrictions are off. Eligible users can still submit outside these dates.'),'Published mistaken for enforced');
 const schedule=document.querySelector('[aria-label="Submission schedule status"]')?.closest('.space-y-5');
 check(schedule?.querySelectorAll('time').length===2,'Opening and closing dates are not grouped');
 check(document.documentElement.scrollWidth<=innerWidth+1,'Window details overflow on mobile');
 document.querySelector<HTMLDetailsElement>('[data-record-page] details')!.open=true;await until(()=>document.querySelector('[aria-label="Window history"]'));check(!text().includes('No personal extra time granted.'),'Empty extra time hint remains');
 await click('Back to periods & deadlines');await until(()=>!document.querySelector('[data-record-page]'));check(!document.querySelector('[aria-label="Window history"]'),'Record history leaked into overview');
});
await scenario('Supervisor and Panel distinguish early closure from formal closure after the deadline',async()=>{
 for(const activity of ['SUPERVISOR_APPLICATION','PANEL_RECOMMENDATION'] as const){
  for(const effectiveStatus of ['OPEN','ENDED'] as const){
   await mount('/dashboard/periods?semester=9',{appointment:{activity,effectiveStatus}});
   if(activity==='PANEL_RECOMMENDATION')await click('View Panel recommendations');
   await until(()=>document.getElementById('operational-period-1'));
   await click('Manage window');
   const label=effectiveStatus==='ENDED'?'Close period':'Close submissions early';
   await until(()=>document.querySelector('[data-record-page]'));
   check(buttons().some(node=>node.textContent?.trim()===label),`${activity} ${effectiveStatus} missing ${label}`);
   check(!buttons().some(node=>node.textContent?.trim()===(effectiveStatus==='ENDED'?'Close submissions early':'Close period')),'Wrong close action also shown');
   check(document.querySelector('[aria-label="Submission schedule status"]')?.textContent===(effectiveStatus==='ENDED'?'Deadline passed':'Open'),'Schedule status is unclear');
   check(buttons().some(node=>node.textContent?.trim()==='Extend deadline'),'Deadline extension missing');
   await click(label);
   const dialog=document.querySelector('dialog[open]');
   check(dialog?.querySelector('h2')?.textContent?.trim()===label,'Closure dialog label differs from the action');
   check(dialog?.textContent?.includes('Date restrictions are off'),'Closure implies unrestricted submissions will stop');
  }
 }
});
await scenario('missing timeline offers setup while period access remains available',async()=>{
 await mount('/dashboard/periods?semester=9',{missing:true});await click('Manage window');await until(()=>text().includes('No calendar exists for this semester yet'));
 check(document.querySelector('a[href="/dashboard/timeline?semester=9"]'),'Timeline setup loses semester');check(!buttons().some(node=>node.textContent?.trim()==='Create linked event'),'Creation offered without timeline');check(buttons().some(node=>node.textContent?.trim()==='Extend deadline'),'No timeline blocks period controls');
});
await scenario('existing event linking is explicit and updates the displayed connection',async()=>{
 await mount();await click('Manage window');await click('Link existing event');await until(()=>document.querySelector('dialog[open]'));await choose('period-calendar-event','Existing calendar event');await click('Link event');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));await until(()=>text().includes('Linked: Existing calendar event'));
 check(writes[0].body.operationalPeriodId===1&&writes[0].method==='PATCH','Wrong link owner');
});
await scenario('new linked event is one atomic write and retains research phase and audience',async()=>{
 await mount();await click('Manage window');await click('Create linked event');await until(()=>document.querySelector('dialog[open]'));await choose('period-calendar-phase','Research Project 2');await click('Create linked event');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
 check(writes[0].path==='/api/dashboard/timeline/entries/','Wrong endpoint');check(writes[0].body.operationalPeriodId===1&&writes[0].body.semesterId===9&&writes[0].body.level==='P2','Wrong ownership or scope');check(writes[0].body.targetRoles.includes('STUDENT'),'Audience lost');await until(()=>text().includes('Linked: Main Supervisor intake'));
});
await scenario('committed linked event with failed refresh cannot be resubmitted',async()=>{
 await mount();await click('Manage window');failAfterWrite=true;await click('Create linked event');await until(()=>document.querySelector('dialog[open]'));await click('Create linked event');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));await until(()=>text().includes('latest record could not be loaded')||text().includes('Timeline connection could not be checked'));
 check(!buttons().some(node=>node.textContent?.trim()==='Create linked event'),'Failed read offers duplicate creation');check(writes.length===1,'Event saved more than once');
});
await scenario('period anchors still reveal the owning activity',async()=>{
 await mount('/dashboard/periods?semester=9#marks-period-4');await until(()=>document.querySelector('#marks-period-4'));check(document.querySelector('#period-panel-MARKS'),'Marks anchor selected wrong activity');
 await mount('/dashboard/periods?semester=9#operational-period-1');await until(()=>document.activeElement?.id==='operational-period-1');
 await mount('/dashboard/periods?semester=9&manage=window#operational-period-1');await until(()=>document.querySelector('[data-record-page]'));check(buttons().some(node=>node.textContent?.trim()==='Back to periods & deadlines'),'Linked appointment window not opened');
 await mount('/dashboard/periods?semester=9&manage=window#marks-period-4');await until(()=>document.querySelector('[data-record-page]'));check(buttons().some(node=>node.textContent?.trim()==='Back to periods & deadlines'),'Linked Marks window not opened');
});
await scenario('closed semester keeps appointment edits disabled and Marks recovery available',async()=>{
 await mount('/dashboard/periods?semester=8',{closed:true});check(buttons().find(node=>node.textContent?.trim()==='Add submission window')?.disabled,'Closed semester editable');await click('Manage window');await until(()=>document.querySelector('[data-record-page]'));check(buttons().find(node=>node.textContent?.trim()==='Archive window')?.disabled,'Closed archive enabled');check(!buttons().some(node=>node.textContent?.trim()==='Create linked event'),'Closed calendar editable');await click('Back to periods & deadlines');await until(()=>!document.querySelector('[data-record-page]'));await click('View Marks evaluations');await click('Manage window');await click('Grant individual extra time');await until(()=>document.querySelector('dialog[open]'));check(text().includes('Selected cases / tasks'),'Closed Marks has no selected-task recovery');check(text().includes('Synthetic Student'),'Eligible unfinished task missing');const everyone=[...document.querySelectorAll<HTMLOptionElement>('dialog option')].find(node=>node.value==='everyone');check(everyone?.disabled,'Closed semester permits blanket extension');
});
await scenario('Marks destination selects exact period and locks semester context',async()=>{
 await mount('/marks/config?semester=9&period=4');await until(()=>text().includes('Period configuration'));
 check(!text().includes('Other semester evaluation'),'Other-semester list leaked');const name=document.querySelector<HTMLInputElement>('input[required]')!;check(name.value==='Semester evaluation','Requested period not selected');
 const selects=[...document.querySelectorAll<HTMLButtonElement>('[role="combobox"]')];check(selects.some(node=>node.textContent?.includes(semester.label)&&node.disabled),'Semester can silently change');check(writes.length===0,'Context navigation mutated Marks');
});
await scenario('invalid or mismatched Marks context fails without fallback',async()=>{
 await mount('/marks/config?semester=9&period=5');await until(()=>text().includes('does not belong'));check(!document.querySelector('form'),'Mismatched context shows editable form');
 await mount('/marks/config?semester=bad');await until(()=>text().includes('context is invalid'));check(!document.querySelector('form'),'Invalid context fell back');
});
await scenario('expired drafts allow editing but block publication',async()=>{
 await mount('/dashboard/periods?semester=9',{appointment:{activity:'SUPERVISOR_APPLICATION',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',closesAt:new Date(Date.now()-60000).toISOString()}});
 await click('Manage window');
 await until(()=>text().includes('This window has expired.'));
 check(buttons().find(node=>node.textContent?.trim()==='Review and publish')?.disabled,'Expired window can publish');
 await click('Edit draft');await until(()=>document.querySelector('dialog[open]'));
 check(!writes.length,'Editing expired draft wrote changes');
});
await scenario('started windows describe the effect of date restrictions before publication',async()=>{
 for(const enforced of [false,true]){
   const activity=enforced?'PANEL_RECOMMENDATION':'SUPERVISOR_APPLICATION';
   await mount('/dashboard/periods?semester=9',{enforced,appointment:{activity,lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',opensAt:new Date(Date.now()-3600000).toISOString(),closesAt:new Date(Date.now()+3600000).toISOString()}});
   if(enforced)await click('View Panel recommendations');
   await click('Manage window');await click('Review and publish');
   const reviewText=()=>document.querySelector('dialog[open]')?.textContent;
   await until(()=>reviewText()?.includes('The opening time has passed.'));
   check(!writes.length&&reviewText()?.includes(enforced?'submit immediately':'Date restrictions are off'),'Incorrect access warning');
   await click(enforced?'Publish and open':'Publish schedule');
   await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
   check(writes[0].body.confirmStarted===true,'Missing confirmation');
 }
});
await scenario('managed window blocks stale actions and offers visible reload after committed publication',async()=>{
 await mount('/dashboard/periods?semester=9',{appointment:{activity:'SUPERVISOR_APPLICATION',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',opensAt:new Date(Date.now()+3600000).toISOString(),closesAt:new Date(Date.now()+7200000).toISOString()}});
 await click('Manage window');failPeriodAfterWrite=true;await click('Review and publish');await until(()=>document.querySelector('dialog[open]'));await click('Confirm change');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
 check(text().includes('Synthetic period read failed'),'Read error hidden behind record');check(buttons().find(node=>node.textContent?.trim()==='Review and publish')?.matches(':disabled'),'Stale draft can publish again');check(!buttons().some(node=>node.textContent?.trim()==='Create linked event'),'Stale window can create calendar event');
 periodFailure=false;await click('Reload window');await until(()=>buttons().some(node=>node.textContent?.trim()==='Extend deadline'));check(writes.length===1,'Read failure caused duplicate publication');
});
await scenario('Marks semester-only context opens details and returns to its scoped list',async()=>{
 await mount('/marks/config?semester=9');check(!document.querySelector('form'),'Browsing unexpectedly opens editor');
 await click('Manage period');await until(()=>text().includes('Period configuration'));
 check(document.querySelector<HTMLInputElement>('input[required]')?.value==='Semester evaluation','Selection lost fields');
 await click('Back to Mark Entry Periods');await until(()=>document.querySelector('[aria-label="Configured evaluation periods"]'));
 check(!document.querySelector('form')&&!text().includes('Other semester evaluation'),'Returning leaked editor or another semester');
 await click('Manage period');await until(()=>text().includes('Period configuration'));
 check(document.querySelector<HTMLInputElement>('input[required]')?.value==='Semester evaluation','Reopening lost identity');
});
await scenario('late Marks selection cannot overwrite a newly selected semester context',async()=>{
 await mount('/marks/config?semester=9');holdMarksDetail=true;await click('Manage period');await until(()=>releaseMarksDetail!==null);void router!.navigate('/marks/config?semester=10');
 await until(()=>text().includes('Saving changes'));check(router!.state.location.search==='?semester=9','Pending period selection allowed context replacement');
 holdMarksDetail=false;releaseMarksDetail!();await until(()=>[...document.querySelectorAll('p.card-value')].some(node=>node.textContent==='Semester II 2026/2027'));await until(()=>!text().includes('Loading evaluation periods'));
 await new Promise(resolve=>setTimeout(resolve,40));check(!text().includes('Period configuration'),`Old detail replaced new context: ${text().slice(-1800)}`);check(!document.querySelector('form'),'Old period editor leaked');
});
await scenario('late Marks save cannot insert an old record into a new semester context',async()=>{
 await mount('/marks/config?semester=9',{draftMarks:true});await click('Manage period');await until(()=>text().includes('Period configuration'));
 input(document.querySelector<HTMLInputElement>('input[required]')!,'Updated prior semester');await new Promise(resolve=>setTimeout(resolve,20));holdMarksWrite=true;await click('Save changes');await until(()=>releaseMarksWrite!==null);
 void router!.navigate('/marks/config?semester=10');await until(()=>text().includes('Saving changes'));check(router!.state.location.search==='?semester=9','Pending save allowed context replacement');
 holdMarksWrite=false;releaseMarksWrite!();await until(()=>[...document.querySelectorAll('p.card-value')].some(node=>node.textContent==='Semester II 2026/2027'));await until(()=>!text().includes('Loading evaluation periods'));check(!text().includes('Updated prior semester'),'Old save inserted into new list');check(!document.querySelector('form'),'Old save reopened editor');
});
await scenario('creation modal links an existing event in the same draft request',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');await until(()=>document.querySelector('dialog[open]'));await choose('submission-window-calendar-event','Existing calendar event');
 check(text().includes('Saving these dates also updates the calendar'),'Date ownership consequence hidden');const form=document.querySelector<HTMLFormElement>('dialog form')!;input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'Linked intake');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');await new Promise(resolve=>setTimeout(resolve,20));await click('Create draft');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
 check(writes[0].body.timelineEntryId===12,'Event missing from atomic creation');check(writes[0].path==='/api/academics/operational-periods/','Extra link write used');await click('Manage window');await until(()=>text().includes('Linked: Existing calendar event'));check(!enforcement.SUPERVISOR_APPLICATION,'Linking enabled date restrictions');
});
await scenario('creation modal guards dirty dismissal and missing timeline remains optional',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true,missing:true});const trigger=buttons().find(node=>node.textContent?.trim()==='Add submission window')!;trigger.focus();trigger.click();await until(()=>document.querySelector('dialog[open]'));check(text().includes('No calendar exists for this semester'),'Missing timeline unexplained');
 input(document.querySelector<HTMLInputElement>('dialog #submission-window-name')!,'Unsaved intake');await new Promise(resolve=>setTimeout(resolve,20));await click('Cancel');await until(()=>text().includes('Discard unsaved changes?'));await click('Keep editing');await until(()=>document.querySelectorAll('dialog[open]').length===1);check(document.querySelector<HTMLInputElement>('dialog #submission-window-name')?.value==='Unsaved intake','Dismissal lost fields');
 document.querySelector('dialog[open]')!.dispatchEvent(new Event('cancel',{cancelable:true}));await until(()=>text().includes('Discard unsaved changes?'));await click('Discard changes');await until(()=>!document.querySelector('dialog[open]'));check(writes.length===0,'Discard wrote data');await until(()=>document.activeElement===trigger);
});
await scenario('event conflict preserves form values and allows explicit unlinked recovery',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');await until(()=>document.querySelector('dialog[open]'));await choose('submission-window-calendar-event','Existing calendar event');const form=document.querySelector<HTMLFormElement>('dialog form')!;
 input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'Recoverable intake');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');failCreationLink=true;await new Promise(resolve=>setTimeout(resolve,20));await click('Create draft');await until(()=>text().includes('Selected event is already linked'));check(periods.length===0,'Failed atomic creation left a draft');await click('Reload calendar events');await until(()=>!form.querySelector('fieldset')?.matches(':disabled'));
 check(form.querySelector<HTMLInputElement>('#submission-window-name')?.value==='Recoverable intake','Conflict lost inputs');await choose('submission-window-calendar-event','Do not link now');failCreationLink=false;await click('Create draft');await until(()=>writes.length===2&&!document.querySelector('dialog[open]'));check(!writes[1].body.timelineEntryId,'Recovery silently retained link');check(periods.length===1,'Recovery duplicated draft');
});
await scenario('event conflict can recover without a link when calendar refresh fails',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');await choose('submission-window-calendar-event','Existing calendar event');const form=document.querySelector<HTMLFormElement>('dialog form')!;
 input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'Offline calendar recovery');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');failCreationLink=true;await new Promise(resolve=>setTimeout(resolve,20));await click('Create draft');await until(()=>text().includes('Selected event is already linked'));calendarFailure=true;await click('Reload calendar events');await until(()=>text().includes('Synthetic calendar unavailable'));await click('Continue without timeline link');await until(()=>!form.querySelector('fieldset')?.matches(':disabled'));
 check(form.querySelector<HTMLInputElement>('#submission-window-name')?.value==='Offline calendar recovery','Recovery lost inputs');await click('Create draft');await until(()=>writes.length===2&&!document.querySelector('dialog[open]'));check(!writes[1].body.timelineEntryId,'Unlinked recovery sent a stale link');check(periods.length===1,'Recovery duplicated draft');
});
await scenario('pending modal save blocks dismissal and duplicate submission',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');const form=document.querySelector<HTMLFormElement>('dialog form')!;input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'Pending intake');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');holdWindowWrite=true;await new Promise(resolve=>setTimeout(resolve,20));await click('Create draft');await until(()=>releaseWindowWrite!==null);
 check(form.querySelector('input')?.matches(':disabled'),'Fields editable during save');check(buttons().find(node=>node.getAttribute('aria-label')==='Close submission window')?.disabled,'Close allowed during save');document.querySelector('dialog[open]')!.dispatchEvent(new Event('cancel',{cancelable:true}));await click('Cancel');form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));check(writes.length===1,'Duplicate request sent');check(document.querySelector('dialog[open]'),'Saving modal dismissed');holdWindowWrite=false;releaseWindowWrite!();await until(()=>!document.querySelector('dialog[open]'));check(writes.length===1,'Save repeated');
});
await scenario('draft editing uses the modal and retains the existing revision contract',async()=>{
 await mount('/dashboard/periods?semester=9',{draft:true});await click('Manage window');await click('Edit draft');await until(()=>document.querySelector('dialog[open]'));check(!document.querySelector('[data-record-page]'),'Editor still replaces page');const form=document.querySelector<HTMLFormElement>('dialog form')!;input(form.querySelector<HTMLInputElement>('#submission-window-name')!,'Revised intake');await new Promise(resolve=>setTimeout(resolve,20));check(buttons().find(node=>node.textContent?.trim()==='Save draft')?.disabled,'Audit reason optional');input(form.querySelector<HTMLTextAreaElement>('textarea')!,'Corrected draft title');await new Promise(resolve=>setTimeout(resolve,20));await click('Save draft');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));check(writes[0].method==='PATCH'&&writes[0].body.expectedRevision===1,'Edit lost concurrency guard');check(writes[0].body.reason==='Corrected draft title','Audit reason missing');
});
await scenario('confirmed dirty navigation closes the modal even for same-semester anchors',async()=>{
 await mount('/dashboard/periods?semester=9');await click('Add submission window');input(document.querySelector<HTMLInputElement>('dialog #submission-window-name')!,'Discard for navigation');await new Promise(resolve=>setTimeout(resolve,20));await router!.navigate('/dashboard/periods?semester=9#marks-period-4');await until(()=>text().includes('Discard unsaved changes?'));await click('Discard changes');await until(()=>!document.querySelector('dialog[open]'));await until(()=>document.querySelector('#period-panel-MARKS'));check(writes.length===0,'Navigation saved draft');
});

await scenario('event search and results share one bounded popup with keyboard dismissal',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true,many:true});await click('Add submission window');await until(()=>document.querySelector('dialog[open]'));
 check(!document.querySelector('[data-submission-window-body] input[type="search"]'),'Disconnected search field remains');document.getElementById('submission-window-calendar-event')!.click();await until(()=>document.querySelector('input[role="combobox"]'));
 let search=document.querySelector<HTMLInputElement>('input[role="combobox"]')!;check(search.closest('[role="dialog"]')?.querySelector('[role="listbox"]'),'Search and results are separate');check(document.activeElement===search,'Popup search did not receive focus');input(search,'Semester event 79');await new Promise(resolve=>setTimeout(resolve,20));await choose('submission-window-calendar-event','Semester event 79');
 check(!document.querySelector('input[role="combobox"]'),'Popup did not close after selection');check(!requiredPickerValue('submission-opens-date'),'Selection silently filled dates');document.getElementById('submission-window-calendar-event')!.click();await until(()=>document.querySelector('input[role="combobox"]'));search=document.querySelector<HTMLInputElement>('input[role="combobox"]')!;input(search,'Semester event 80');await new Promise(resolve=>setTimeout(resolve,20));search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await until(()=>!document.querySelector('input[role="combobox"]'));check(document.getElementById('submission-window-calendar-event')?.textContent?.includes('Semester event 80'),'Enter did not choose the matching event');document.getElementById('submission-window-calendar-event')!.click();await until(()=>document.querySelector('input[role="combobox"]'));search=document.querySelector<HTMLInputElement>('input[role="combobox"]')!;input(search,'no match exists');await until(()=>text().includes('No options match your search'));search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await until(()=>!document.querySelector('input[role="combobox"]'));check(document.querySelector('dialog[open]'),'Escape closed the form');check(document.getElementById('submission-window-calendar-event')?.textContent?.includes('Semester event 80'),'Search lost selection');
 document.getElementById('submission-window-calendar-event')!.click();await until(()=>document.querySelector('[role="listbox"]'));const list=document.querySelector<HTMLElement>('[role="listbox"]')!;check(list.getBoundingClientRect().height<=289,'Event list grew without bound');check(list.scrollHeight>list.clientHeight,'Long event list is not scrollable');search=document.querySelector<HTMLInputElement>('input[role="combobox"]')!;for(let i=0;i<20;i++){search.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,2));}for(let i=0;i<16;i++){search.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,2));}const active=document.getElementById(search.getAttribute('aria-activedescendant')!)!.getBoundingClientRect(),bounds=list.getBoundingClientRect();check(active.top>=bounds.top-1&&active.bottom<=bounds.bottom+1,'Keyboard active result scrolled out of view');search.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));await until(()=>!document.querySelector('input[role="combobox"]'));check(document.getElementById('submission-window-calendar-event')?.textContent?.includes('Semester event 80'),'Tab silently changed selection');check(document.activeElement?.textContent==='Use these dates','Tab did not continue from event field');
});
await scenario('event days fill only the real schedule and confirm before replacing entered dates',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');await choose('submission-window-calendar-event','Existing calendar event');await click('Use these dates');
 const date=()=>requiredPickerValue('submission-opens-date'),time=()=>requiredPickerValue('submission-opens-time');
 check(date()==='2026-10-01','Opening calendar day missing');check(requiredPickerValue('submission-closes-date')==='2026-10-20','Closing calendar day missing');check(!time(),'Import invented a time');check(buttons().find(node=>node.textContent?.trim()==='Create draft')?.disabled,'Missing time accepted');check(document.querySelectorAll('dialog #submission-opens-time, dialog #submission-closes-time').length===2,'Duplicate time fields remain');check(!text().includes('Apply event dates'),'Import mini-form remains');
 await fillSchedule('2026-10-02T09:00','2026-10-21T17:00');await click('Use these dates');await until(()=>text().includes('Replace entered dates?'));await click('Cancel');check(date()==='2026-10-02','Cancel replaced date');await click('Use these dates');await click('Replace dates');await until(()=>date()==='2026-10-01');check(time()==='09:00','Import replaced entered time');check(writes.length===0,'Import wrote data');
});
await scenario('modal keeps header and footer visible while only its body scrolls',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');await choose('submission-window-calendar-event','Existing calendar event');const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!,body=dialog.querySelector<HTMLElement>('[data-submission-window-body]')!,header=dialog.querySelector('header')!,footer=dialog.querySelector('footer')!;
 const before=[header.getBoundingClientRect().top,footer.getBoundingClientRect().bottom];body.scrollTop=body.scrollHeight;await new Promise(resolve=>setTimeout(resolve,20));check(Math.abs(header.getBoundingClientRect().top-before[0])<1&&Math.abs(footer.getBoundingClientRect().bottom-before[1])<1,'Shell moved with body scroll');check(footer.getBoundingClientRect().bottom<=window.innerHeight,'Footer outside viewport');check(dialog.scrollWidth<=dialog.clientWidth+1,'Modal overflows horizontally');check(body.scrollHeight<=body.clientHeight+1||body.scrollTop>0,'The dialog body could not scroll');check(['hidden','clip'].includes(getComputedStyle(dialog).overflowY)||dialog.scrollHeight<=dialog.clientHeight+1,'Outer dialog has a second scrollbar ('+getComputedStyle(dialog).overflowY+' '+dialog.scrollHeight+'/'+dialog.clientHeight+')');check(parseFloat(getComputedStyle(dialog.querySelector('.form-label')!).fontSize)>=13,'Labels too small');
});
await scenario('linked draft editing explains timeline impact and keeps restrictions separate',async()=>{
 await mount('/dashboard/periods?semester=9',{draft:true,linked:true});await click('Manage window');await until(()=>buttons().some(node=>node.textContent?.trim()==='Edit draft'));
 check(document.querySelector('[aria-label="Calendar event connection"]')?.textContent?.includes('Linked event dates follow this window.'),'Linked window does not explain date syncing');
 await click('Edit draft');await until(()=>document.querySelector('dialog[open]'));check(text().includes('calendar event: Existing calendar event'),'Linked edit target missing');check(text().includes('Saving these dates also updates'),'Linked edit impact missing');
});
await scenario('extension confirms common timeline changes and personal extra time separately',async()=>{
 await mount('/dashboard/periods?semester=9',{linked:true,enforced:true});await click('Manage window');await click('Extend deadline');
 const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!;
 const commonSize=dialogSize(dialog);
 const future=new Date(Date.now()+86400000).toISOString().slice(0,16);
 await pickDateTime('period-extension-deadline',future);await until(()=>text().includes('reopen submissions'));
 check(text().includes('These displayed dates will update too.'),'Common extension hides timeline effect');
 dialog.querySelector<HTMLButtonElement>('button[role="combobox"]')!.click();await until(()=>dialog.querySelector('[role="listbox"]'));
 [...dialog.querySelectorAll<HTMLElement>('[role="option"]')].find(node=>node.textContent?.trim()==='Selected cases')!.click();
 await until(()=>dialog.querySelector('table[aria-label="Eligible appointment cases"]'));
 check(dialog.querySelectorAll('table input[type="checkbox"]').length===1,'Supervisor does not use the multi-case picker');
 check(dialogSize(dialog)===commonSize,'Supervisor extension dialog resized when switching scope');
 check(dialog.textContent?.includes('general deadline and linked timeline remain unchanged'),'Personal extra time should explain what happens to the common dates');
 check(!dialog.querySelector('[aria-label="Extension impact"]')?.textContent?.includes('reopen submissions'),'Personal extra time claims to reopen common window');
});
await scenario('appointment extension searches and pages eligible cases and submits the selected identities',async()=>{
 await mount('/dashboard/periods?semester=9',{appointment:{activity:'PANEL_RECOMMENDATION',effectiveStatus:'ENDED'}});
 candidateCount=80;candidateReadFailure=true;
 await click('View Panel recommendations');await click('Manage window');await click('Extend deadline');
 const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!;
 const commonSize=dialogSize(dialog);
 check(candidateReads===0,'Common extensions should not load candidates');
 dialog.querySelector<HTMLButtonElement>('button[role="combobox"]')!.click();
 await until(()=>dialog.querySelector('[role="option"]'));
 [...dialog.querySelectorAll<HTMLElement>('[role="option"]')].find(option=>option.textContent?.trim()==='Selected cases')!.click();
 await until(()=>dialog.textContent?.includes('Synthetic eligibility read failed'));
 candidateReadFailure=false;await click('Retry');
 const cases=()=>[...dialog.querySelectorAll<HTMLInputElement>('table[aria-label="Eligible appointment cases"] input[type="checkbox"]')];
 await until(()=>cases().length===10);
 check(candidateReads===2&&dialog.classList.contains('max-w-4xl'),'Expected one lazy read, one retry and a wider dialog');
 check(dialogSize(dialog)===commonSize,'Panel extension dialog resized when switching scope');
 check(dialog.scrollWidth<=dialog.clientWidth+1,'Case table overflows the dialog');
 const search=dialog.querySelector<HTMLInputElement>('input[type="search"]')!;
 input(search,'lecturer 7');await until(()=>text().includes('Select all matching (11)'));
 await click('Select all matching (11)');await until(()=>dialog.textContent?.includes('11 selected'));
 await click('Next');await until(()=>cases().length===1);
 check(cases()[0].checked,'Select all matching missed cases on another page');
 await click('Clear selection');await until(()=>!cases()[0].checked);
 input(search,'');await until(()=>cases()[0]?.getAttribute('aria-label')?.includes('AP001'));
 await click('Next');await until(()=>cases()[0]?.getAttribute('aria-label')?.includes('AP011'));
 cases()[0].click();
 input(search,'lecturer 75');await until(()=>cases().length===1&&cases()[0].getAttribute('aria-label')?.includes('AP075'));
 await click('Select all matching (1)');
 input(search,'no match');await until(()=>dialog.textContent?.includes('No cases match your search.'));
 check(dialog.textContent?.includes('2 selected'),'Selected cases were lost after filtering');
 await pickDateTime('period-extension-deadline',new Date(Date.now()+86400000).toISOString().slice(0,16));
 input(dialog.querySelector('textarea')!,'Approved extra time');
 await until(()=>buttons().some(button=>button.textContent?.trim()==='Save extension'&&!button.disabled));
 await click('Save extension');await until(()=>!document.querySelector('dialog[open]'));
 check(writes.length===1&&writes[0].path==='/api/academics/operational-periods/1/exceptions/','Selected cases were not saved in a single request');
 check(JSON.stringify(writes[0].body.cases)===JSON.stringify([{studentId:21,participantId:111},{studentId:85,participantId:175}]),'Submitted identities did not match the selected rows');
});
await scenario('overview enforcement reason protects route navigation and preserves Keep editing',async()=>{
 await mount('/dashboard/periods?semester=9',{enforced:true});await click('Turn off date restrictions');await until(()=>document.querySelector('dialog[open] textarea'));const field=document.querySelector<HTMLTextAreaElement>('dialog[open] textarea')!;input(field,'Keep my rationale');await new Promise(resolve=>setTimeout(resolve,20));await router!.navigate('/marks/config?semester=9');await until(()=>text().includes('Discard unsaved changes?'));check(field.value==='Keep my rationale','Route prompt lost reason');await click('Stay on this page');check(router!.state.location.pathname==='/dashboard/periods','Keep editing allowed navigation');check(field.value==='Keep my rationale','Keep editing discarded reason');
});
await scenario('pending window save continues requested route after commit',async()=>{
 await mount('/dashboard/periods?semester=9',{empty:true});await click('Add submission window');input(document.querySelector<HTMLInputElement>('dialog #submission-window-name')!,'Pending intake');await fillSchedule('2026-10-01T08:00','2026-10-20T17:00');holdWindowWrite=true;await click('Create draft');await until(()=>releaseWindowWrite);void router!.navigate('/marks/config?semester=9');await until(()=>text().includes('Saving changes')||text().includes('Saving submission window'));releaseWindowWrite!();releaseWindowWrite=null;await until(()=>router!.state.location.pathname==='/marks/config');check(periods.length===1,'Pending route lost committed window');
});

window.parent.postMessage({type:'periods-workspace-results',width:innerWidth,results},location.origin);
} else {
 await mount();
 if(preview==='extension-register'){
  await scenario('Managed Marks period opens extension page and returns with filters preserved',async()=>{
   extensionRows=[{id:91,taskId:44,studentId:'S001',studentName:'Extension Student',programme:'Programme A',evaluatorName:'Test Evaluator',evaluatorRole:'Supervisor',deadline:'2026-11-22T09:00:00Z',status:'ACTIVE',reason:'Faculty approval',grantedBy:{id:1,name:'Office'},createdAt:'2026-11-09T01:00:00Z',revokedAt:null,revocationReason:'',supersedesId:null,canRevoke:true,submissionStatus:'DRAFT'}];
   await click('View Marks evaluations');await click('Manage window');await until(()=>document.querySelector('[aria-label="Extensions"]')?.textContent?.includes('1 active grant'));
   await click('View individual extra time');await until(()=>document.querySelector('[data-record-page] h1')?.textContent==='Extension details');
   check(!text().includes('Submission schedule'),'Period content competes with extension details');
   input(document.querySelector<HTMLInputElement>('input[type="search"]')!,'S001');await new Promise(resolve=>setTimeout(resolve,30));
   await click('Back to period');await until(()=>document.querySelector('[data-record-page] h1')?.textContent===marksBase.name);
   await click('View individual extra time');await until(()=>document.querySelector('[data-record-page] h1')?.textContent==='Extension details');
   check(document.querySelector<HTMLInputElement>('input[type="search"]')!.value==='S001','Returning lost extension filters');
   check(writes.length===0,'Navigation mutated records');
   check(document.documentElement.scrollWidth<=innerWidth+1,'Managed page overflows');
  });
  await scenario('Late-submission shortcut can grant time only to the selected task',async()=>{
   await mount('/dashboard/periods?semester=8&manage=window&task=999#marks-period-6',{closed:true});
   await until(()=>text().includes('no longer available for a late submission decision'));
   check(!document.querySelector('dialog[open]')&&writes.length===0,'Stale task fell back to a different grant');
   await mount('/dashboard/periods?semester=8&manage=window&task=44#marks-period-6',{closed:true});
   await until(()=>document.querySelector('dialog[open]'));
   const form=document.querySelector('dialog[open]')!;
   check(form.textContent?.includes('Synthetic Student')&&form.textContent?.includes('Synthetic Lecturer'),'Exact student and evaluator missing');
   check(!form.textContent?.includes('Another Student')&&!form.textContent?.includes('Everyone in period scope'),'Shortcut can affect another task');
   check(writes.length===0,'Opening the shortcut wrote data');
   await pickDateTime('period-extension-deadline','2026-12-01T15:30');
   input(form.querySelector<HTMLTextAreaElement>('textarea')!,'Approved late submission');
   await until(()=>buttons().some(button=>button.textContent?.trim()==='Grant extra time'&&!button.disabled));
   await click('Grant extra time');
   await until(()=>!document.querySelector('dialog[open]'));
   check(writes.length===1&&writes[0].path==='/api/marks/completion-windows/','Shortcut did not use the individual grant endpoint');
   check(JSON.stringify(writes[0].body.taskIds)==='[44]','Grant affected another task');
   check(writes[0].body.deadline==='2026-12-01T07:30:00.000Z','Deadline did not use Malaysia time');
   await until(()=>text().includes('The evaluator can now submit this task.'));
   check(!document.querySelector('dialog[open]'),'Refresh reopened the grant dialog');
  });
  window.parent.postMessage({type:'periods-workspace-results',results},location.origin);
 }
 if(preview==='restriction-review') {
  await scenario('shared window is readable once and discard uses a nested modal',async()=>{
   const prior={scope:base.programmeScope,programmes:base.programmes};base.programmeScope='ALL';base.programmes=[];
   await mount();base.programmeScope=prior.scope;base.programmes=prior.programmes;
   await click('Review and enable');await until(()=>document.querySelector('dialog[open]'));
   const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!;
   const review=dialog.querySelector<HTMLElement>('[aria-label="Programme coverage review"]')!;
   check(review.querySelectorAll('article').length===1,'Shared window repeated for each programme');
   check(review.querySelectorAll('article ul li').length===PROGRAMME_OPTIONS.length,'Programme coverage lost');
   check(review.querySelectorAll('dl time').length===2,'Opening/closing schedule not separated');
   check(dialog.scrollWidth<=dialog.clientWidth+1,'Review overflows horizontally');
   if(innerWidth>=1024)check(dialog.getBoundingClientRect().width>=700,'Review modal is still too narrow');
   const checkbox=dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
   const checkboxBounds=checkbox.getBoundingClientRect(),labelBounds=checkbox.nextElementSibling!.getBoundingClientRect();
   check(Math.abs(checkboxBounds.top-labelBounds.top)<=6,'Acknowledgement checkbox misaligned');
   checkbox.click();const reason=dialog.querySelector<HTMLTextAreaElement>('textarea')!;input(reason,'Preserve my review');await new Promise(resolve=>setTimeout(resolve,20));
   await click('Close dialog');await until(()=>document.querySelectorAll('dialog[open]').length===2);
   const prompt=[...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)!;
   check(prompt.textContent?.includes('Discard unsaved changes?'),'Discard is not a separate modal');
   check(!dialog.querySelector('[role="alert"]'),'Inline discard box remains');
   check(prompt.contains(document.activeElement),'Discard modal does not trap focus');
   await click('Keep editing');await until(()=>document.querySelectorAll('dialog[open]').length===1);
   check(reason.value==='Preserve my review'&&checkbox.checked,'Keep editing lost input');
   await click('Close dialog');await until(()=>document.querySelectorAll('dialog[open]').length===2);
   await click('Discard changes');await until(()=>!document.querySelector('dialog[open]'));
   check(writes.length===0,'Discard mutated restrictions');
  });
  await scenario('coverage gaps remain visible and acknowledgement still gates submission',async()=>{
   await mount();await click('Review and enable');await until(()=>document.querySelector('dialog[open]'));
   check(text().includes('No published window. New submissions will be blocked.'),'Coverage gaps hidden');
   const dialog=document.querySelector<HTMLDialogElement>('dialog[open]')!;
   check(dialog.scrollWidth<=dialog.clientWidth+1,'Coverage gaps overflow');
   const confirm=buttons().find(node=>node.textContent?.trim()==='Confirm change')!;
   input(dialog.querySelector<HTMLTextAreaElement>('textarea')!,'Reviewed programme coverage');await new Promise(resolve=>setTimeout(resolve,20));
   check(confirm.disabled,'Reason bypassed acknowledgement');dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();await new Promise(resolve=>setTimeout(resolve,20));
   await click('Confirm change');await until(()=>writes.length===1&&!document.querySelector('dialog[open]'));
   check(writes[0].body.enabled===true&&writes[0].body.reason==='Reviewed programme coverage','Restriction request changed');
  });
  // Leave the populated review visible for the browser runner's screenshot.
  await mount();await click('Review and enable');await until(()=>document.querySelector('dialog[open]'));
  window.parent.postMessage({type:'periods-workspace-results',results},location.origin);
 }
 if(preview==='window-detail') {
  await scenario('linked draft has separated cards, clear archive action and expandable history',async()=>{
   base.history=[{id:1,action:'CREATE',actorName:'Office reviewer',createdAt:'2026-10-01T00:00:00Z',reason:'',before:{},after:{closesAt:base.closesAt}}];
   await mount('/dashboard/periods?semester=9',{draft:true,linked:true});base.history=[];
   await click('Manage window');await until(()=>document.querySelector('[data-record-page]'));
   check(!buttons().some(node=>['Link existing event','Create linked event','Close history'].includes(node.textContent?.trim()??'')),'Redundant link or close controls remain');
   const record=document.querySelector('[data-record-page]')!;
   const archive=buttons().find(node=>node.textContent?.trim()==='Archive window')!;
   check(archive.classList.contains('bg-rose-600')&&archive.classList.contains('text-white'),'Archive is not solid red');
   check(record.querySelectorAll('dl time').length===2,'Opening/closing dates are missing');
   check(record.querySelectorAll('dl time > span').length===0,'Schedule still splits date and time into tiny lines');
   check(record.querySelectorAll('[aria-label="Submission schedule status"] > span').length===1,'Window has duplicate status badges');
   check(record.textContent?.includes('Malaysia time (UTC+08:00)'),'Schedule timezone missing');
   const history=record.querySelector<HTMLDetailsElement>('details')!;
   check(!history.open,'History starts expanded');history.open=true;
   await until(()=>text().includes('Window created'));
   check(!text().includes('New deadline:'),'Creation repeats current deadline');
   check(!text().includes('CREATE ·'),'Raw audit action exposed');
   history.open=false;await new Promise(resolve=>setTimeout(resolve,30));check(!history.open,'History cannot collapse');
   await click('Edit draft');await until(()=>document.querySelector('dialog[open]'));
   const impact=document.querySelector<HTMLElement>('[aria-label="Linked date impact"]')!;
   check(impact.textContent?.includes('Saving these dates also updates the calendar')&&impact.textContent?.includes('Existing calendar event'),'Linked schedule warning missing');
   check(!!impact.querySelector('svg')&&impact.classList.contains('bg-blue-50'),'Compact information styling and icon missing');
   check(!!(impact.compareDocumentPosition(document.getElementById('submission-opens-date')!)&Node.DOCUMENT_POSITION_FOLLOWING),'Warning must precede schedule inputs');
   check(document.querySelector('dialog[open]')!.scrollWidth<=document.querySelector('dialog[open]')!.clientWidth+1,'Warning causes modal overflow');
   await click('Cancel');await until(()=>!document.querySelector('dialog[open]'));
   await click('Manage window');await until(()=>document.querySelector('[data-record-page]'));
   await click('Archive window');await until(()=>document.querySelector('dialog[open]'));
   check(writes.length===0,'Opening archive confirmation mutated data');
   check(document.documentElement.scrollWidth<=innerWidth+1,'Page overflows');
  });
  await scenario('Marks windows use the same connection and history sections',async()=>{
   await mount('/dashboard/periods?semester=9',{linkedMarks:true});await click('View Marks evaluations');await click('Manage window');
   await until(()=>document.querySelector('[data-record-page]'));
   check(!buttons().some(node=>['Link existing event','Create linked event'].includes(node.textContent?.trim()??'')),'Marks offers another link');
   const history=document.querySelector<HTMLDetailsElement>('[data-record-page] details')!;history.open=true;
   await until(()=>text().includes('No window changes recorded.'));
   check(!buttons().some(node=>node.textContent?.trim()==='Close history'),'Marks retains Close history');
  });
  window.parent.postMessage({type:'periods-workspace-results',results},location.origin);
 }
 if(preview==='window-layout') {
  await scenario('all three expired windows share a status across list and detail without crowding actions',async()=>{
   for(const label of ['Supervisor applications windows','Panel recommendations windows','Marks evaluation windows']) {
    const panel=label==='Panel recommendations windows';
    await mount('/dashboard/periods?semester=9',{marksExpired:true,...(panel?{appointment:{activity:'PANEL_RECOMMENDATION',effectiveStatus:'ENDED'},enforced:true}:{})});
    if(panel)await click('View Panel recommendations');
    if(label==='Marks evaluation windows')await click('View Marks evaluations');
    const table=document.querySelector<HTMLTableElement>(`table[aria-label="${label}"]`)!;
    check(table,'Window table missing');
    const row=table.querySelector('tbody tr')!;
    const cells=row.querySelectorAll('td');
    check(cells.length===6,'Six columns required');
    const badge=cells[4].querySelector('.rounded-full')!;
    check(badge?.textContent==='Deadline passed','Expired window status should describe its schedule');
    check(cells[4].querySelectorAll('.rounded-full').length===1,'Status should have one badge');
    if(label!=='Marks evaluation windows')check(cells[4].textContent?.includes(panel?'Extra time if approved':'Dates unrestricted'),'Appointment access is missing');
    for(const index of [2,3]) {
     check(cells[index].querySelectorAll('time > span').length===2,'Date/time line structure inconsistent');
     check(cells[index].textContent?.includes('MYT'),'Timezone missing');
    }
    if(innerWidth>=1024) {
     const status=cells[4].getBoundingClientRect(),action=cells[5].getBoundingClientRect();
     check(status.width>=85&&action.width>=120,'Status/action columns collapsed');
     check(status.right<=action.left+1,'Status overlaps action');
     check(badge.getBoundingClientRect().right<=action.left,'Status badge overlaps action');
    }
    check(document.documentElement.scrollWidth<=innerWidth+1,'Whole page overflows');
    await click('Manage window');await until(()=>document.querySelector('[data-record-page]'));
    const detailBadge=document.querySelector('[aria-label="Submission schedule status"] > span');
    check(detailBadge?.textContent===badge.textContent&&detailBadge?.className===badge.className,'List and detail badges differ');
    if(label!=='Marks evaluation windows')check(text().includes(panel?'require approved extra time':'Eligible users can still submit'),'Appointment access is unclear');
    check(document.documentElement.scrollWidth<=innerWidth+1,'Detail page overflows');
   }
  });
  window.parent.postMessage({type:'periods-workspace-results',results},location.origin);
 }
 if(preview==='marks')await click('View Marks evaluations');
 if(preview==='window'||preview==='calendar')await click('Manage window');
 if(preview==='calendar')await click('Create linked event');
 if(preview==='restrictions')await click('Review and enable');
 if(preview==='create'||preview==='linked-create'||preview==='event-picker')await click('Add submission window');
 if(preview==='event-picker')document.getElementById('submission-window-calendar-event')!.click();
 if(preview==='linked-create'){await choose('submission-window-calendar-event','Existing calendar event');await click('Use these dates');}
}
