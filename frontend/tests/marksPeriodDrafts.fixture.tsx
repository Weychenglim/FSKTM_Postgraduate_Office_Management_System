import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {createMemoryRouter, RouterProvider, useLocation} from 'react-router';
import {MarkEntryPeriodConfig, MarkEntryRecipientPreview} from '../src/components/MarkEntryPeriodConfig';

const results:{name:string;error?:string}[]=[];
const check=(truth:unknown,message:string)=>{if(!truth)throw Error(message);};
const wait=()=>new Promise(resolve=>setTimeout(resolve,20));
const until=async(predicate:()=>unknown)=>{for(let i=0;i<150;i++){if(predicate())return;await wait();}throw Error('Timeout: '+document.body.innerText.slice(-600));};
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(node=>node.textContent?.trim()===label);
const click=async(label:string)=>{const matches=[...document.querySelectorAll<HTMLButtonElement>('button')].filter(node=>(node.textContent?.trim()===label||node.textContent?.trim().startsWith(label)));const node=matches.find(node=>node.closest('dialog[open]'))??matches[0]??[...document.querySelectorAll('tbody tr')].find(row=>row.querySelector('td .card-value')?.textContent?.trim()===label)?.querySelector<HTMLButtonElement>('button');check(node,'Missing '+label);node!.click();await wait();};
const input=(id:string,value:string)=>{const node=document.getElementById(id) as HTMLInputElement|HTMLTextAreaElement;check(node,'Missing '+id);Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));};
const field=(id:string)=>(document.getElementById(id) as HTMLInputElement|null)?.value;
const archiveReason = 'marks-period-archive-reason';
const archiveConfirm = () => document.querySelector<HTMLButtonElement>('dialog[aria-labelledby="period-archive-title"] button:not([aria-label]):last-child');
const openArchive = async () => { await click('Archive period'); await until(() => document.getElementById(archiveReason)); };
const status=()=>[...document.querySelectorAll('[role="status"]')].map(node=>node.textContent).join(' ');
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const rubric={id:1,familyCode:'RES',name:'Research',description:'',allowedEvaluatorRoles:['SUPERVISOR','PANEL'],version:1,isActive:true,isReady:true,isLocked:false,targetMark:'100',componentTotal:'100',components:[]};
const semester={id:1,code:'2026-1',label:'Semester I 2026/2027',lifecycleStatus:'ACTIVE',effectiveStatus:'ACTIVE',startsOn:'2026-10-01',endsOn:'2027-03-31',isEffectiveActive:true,isReadOnly:false};
const totals={total:0,submitted:0,incomplete:0,overdue:0,supervisor:0,panel:0};
const makePeriod=(id:number,name:string,lifecycleStatus='DRAFT')=>({id,name,assessment:'P1',semester:semester.label,semesterId:1,semesterCode:'2026-1',rubricId:1,rubricName:'Research',programmeScope:'ALL',programmes:[],evaluatorRoles:['SUPERVISOR','PANEL'],opensAt:new Date(Date.now()+86400000).toISOString(),closesAt:new Date(Date.now()+172800000).toISOString(),isOpen:false,lifecycleStatus,effectiveStatus:lifecycleStatus,taskTotals:totals,auditEvents:[]});
let rows=[makePeriod(1,'First'),makePeriod(2,'Second'),makePeriod(3,'Closed','CLOSED')],writes:{path:string;body:any}[]=[],failWrite=0,failRead=false,holdWrite=false,ackRequired=false,recipientCount=0,releaseWrite:(value:Response)=>void=()=>{},root:Root|null=null;
window.fetch=async(url,options={})=>{
 const path=new URL(String(url),location.origin).pathname,method=(options as RequestInit).method??'GET';
 if(method==='GET'&&path.endsWith('/marks/periods/'))return respond(rows.filter(row=>new URL(String(url),location.origin).searchParams.has('includeArchived')||row.lifecycleStatus!=='ARCHIVED'));
 if(method==='GET'&&path.endsWith('/marks/rubrics/'))return respond([rubric]);
 if(method==='GET'&&path.endsWith('/academics/semesters/'))return respond(semesterRows);
 if(method==='GET'&&path.endsWith('/marks/programme-options/'))return respond(['Computer Science']);
 if(method==='GET'&&path.endsWith('/recipient-preview/'))return respond({periodId:1,generatedAt:'2026-10-31T12:00:00+08:00',totals:{students:recipientCount,supervisor:recipientCount,panel:0,total:recipientCount,existing:0,new:recipientCount},missingAppointments:{supervisor:0,panel:0},recipients:Array.from({length:recipientCount},(_,index)=>({matricNo:`TEST-${index}`,studentName:`Student ${index}`,programme:'Computer Science',evaluatorId:1,evaluatorName:'Supervisor',evaluatorRole:'SUPERVISOR',taskStatus:'NEW'}))});
 if(method==='GET'&&path.endsWith('/closure-preview/'))return respond({previewToken:'preview-one',periodId:1,periods:[{periodId:1,name:'First',submitted:0,notStarted:0,draft:0,paused:0,activeWindows:0,unfinished:0}],totals:{submitted:0,notStarted:0,draft:0,paused:0,activeWindows:0,unfinished:0},requiresAcknowledgement:ackRequired});
 const id=Number(path.match(/periods\/(\d+)\//)?.[1]);
 if(method==='GET'&&id)return failRead?respond({detail:'Read failed'},500):respond(rows.find(row=>row.id===id));
 if(method!=='GET'){
  const body=JSON.parse((options as RequestInit).body as string);writes.push({path,body});
  if(failWrite)return respond({detail:'Changed elsewhere'},failWrite);
  if(holdWrite)return new Promise(resolve=>{releaseWrite=resolve;});
  const current=rows.find(row=>row.id===id),next=path.endsWith('/publish/')?'PUBLISHED':path.endsWith('/close/')?'CLOSED':path.endsWith('/archive/')?'ARCHIVED':current?.lifecycleStatus??'DRAFT';
  const row={...(current??makePeriod(4,body.name)),...body,id:id||4,lifecycleStatus:next,effectiveStatus:next};rows=rows.filter(item=>item.id!==row.id).concat(row);return respond(row);
 }
 throw Error(`Unexpected ${method} ${path}`);
};
let router:ReturnType<typeof createMemoryRouter>;
function PeriodRoute(){const location=useLocation();return <MarkEntryPeriodConfig contextSearch={location.search} onBack={()=>void router.navigate('/marks')} onManageSemesters={()=>void router.navigate('/semesters')}/>;}
const mount=async(path='/marks/config',published=false,effectiveStatus='OPEN')=>{root?.unmount();rows=[{...makePeriod(1,'First',published?'PUBLISHED':'DRAFT'),effectiveStatus:published?effectiveStatus:'DRAFT'},makePeriod(2,'Second'),makePeriod(3,'Closed','CLOSED')];writes=[];failWrite=0;failRead=false;holdWrite=false;ackRequired=published;recipientCount=0;root=createRoot(document.getElementById('root')!);router=createMemoryRouter([{path:'/marks/config',element:<PeriodRoute/>},{path:'/marks',element:<div>Marks destination</div>},{path:'/semesters',element:<div>Semesters destination</div>}],{initialEntries:[path]});root.render(<RouterProvider router={router}/>);await until(()=>document.querySelector('[aria-label="Configured evaluation periods"]')||document.getElementById('marks-period-name'));};
const scenario=async(name:string,run:()=>Promise<void>)=>{try{await run();results.push({name});}catch(error){results.push({name,error:String(error)});}};
let semesterRows = [semester];
await scenario('semester groups only offer eligible evaluation semesters', async()=>{
  const draft = {...semester,id:2,label:'Future semester',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT',isEffectiveActive:false,startsOn:'2099-01-01',endsOn:'2099-06-30'};
  semesterRows = [draft, semester,
    {...draft,id:3,label:'Past draft',startsOn:'2000-01-01',endsOn:'2000-06-30'},
    {...semester,id:4,label:'Expired semester',effectiveStatus:'EXPIRED',isEffectiveActive:false},
    {...draft,id:5,label:'Archived semester',lifecycleStatus:'ARCHIVED',effectiveStatus:'ARCHIVED'},
    {...draft,id:6,label:'Closed semester',lifecycleStatus:'CLOSED',effectiveStatus:'CLOSED'}];
  try {
    await mount();
    await click('New period');
    const trigger = document.getElementById('marks-period-semesterId')!;
    trigger.click();
    await until(()=>document.querySelector('[role="listbox"]'));
    const options = [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
    const group = (row:HTMLElement)=>document.getElementById(row.getAttribute('aria-describedby')!)?.textContent;
    check(options.length===2,'Unexpected semester eligibility');
    check(group(options[0])==='Current' && options[0].textContent===semester.label+'Active' && options[0].ariaSelected==='true','Active semester should be selected');
    check(group(options[1])==='Upcoming' && options[1].textContent===draft.label+'Draft','Missing upcoming draft');
    options[1].click();
    await until(()=>trigger.textContent===draft.label);
  } finally { semesterRows = [semester]; }
});

await scenario('initialized new draft and reverted edits leave quietly',async()=>{await mount();await click('New period');check(!!document.getElementById('marks-period-semesterId')&&!!document.getElementById('marks-period-rubricId'),'Default controls missing');await click('Back to Mark Entry Periods');check(!!document.querySelector('[aria-label="Configured evaluation periods"]'),'Seeded draft prompted');await click('New period');input('marks-period-name','Draft');input('marks-period-name','');void router.navigate('/marks');await until(()=>document.body.innerText.includes('Marks destination'));});
await scenario('dirty local return requires consent and editor omits duplicate actions',async()=>{await mount();await click('New period');input('marks-period-name','Local draft');await click('Back to Mark Entry Periods');check(!!document.querySelector('dialog[open]'),'Missing discard review');await click('Stay on this page');check(field('marks-period-name')==='Local draft','Keep erased form');await click('Back to Mark Entry Periods');await click('Discard changes');await until(()=>!!document.querySelector('[aria-label="Configured evaluation periods"]')&&!document.querySelector('dialog[open]'));await click('New period');check(!button('New period')&&!button('Back to period list'),'Editor retains duplicate navigation buttons');});
await scenario('publish final review preserves zero-recipient scope and cancel',async()=>{await mount();await click('First');await until(()=>button('Confirm and publish')&&!button('Confirm and publish')!.disabled);check(!document.querySelector('[aria-label="Recipient preview"]'),'Preview still rendered inline');await click('Preview recipients');check(document.querySelector('dialog[open]')?.textContent?.includes('No marking tasks currently match'),'Recipient modal missing estimate');check(writes.length===0,'Preview wrote changes');await click('Done');check(!document.querySelector('dialog[open]'),'Preview did not close');await click('Confirm and publish');check(writes.length===0,'Published before review');check([...document.querySelectorAll('dialog[open] h3')].some(heading=>heading.textContent==='No recipients matched this preview.'),'Missing shared zero-recipient heading');await click('Cancel');check(writes.length===0,'Cancel wrote');await click('Confirm and publish');await click('Publish period');await until(()=>writes.length===1);check(writes[0].path.endsWith('/publish/')&&Object.keys(writes[0].body).length===0,'Publication payload changed');});
await scenario('archive requires reason and final review',async()=>{await mount();await click('Closed');check(!document.getElementById(archiveReason),'Archive reason shown outside review');await openArchive();check(archiveConfirm()?.disabled,'Archive allowed without reason');input(archiveReason,'Records reconciled');check(writes.length===0,'Archived before review');await click('Cancel');check(writes.length===0&&!document.querySelector('dialog[open]'),'Cancel archived or left the review open');await openArchive();check(field(archiveReason)==='Records reconciled','Cancel lost reason');});
await scenario('conflict preserves draft and blocks stale retry until latest read',async()=>{await mount();await click('First');input('marks-period-name','Local draft');failWrite=409;await click('Save changes');await until(()=>writes.length===1);check(field('marks-period-name')==='Local draft','Conflict erased draft');check(button('Save changes')?.disabled,'Conflict allows retry');check(!button('New period'),'Editor exposes another new period action');await click('Review latest period');check(!!document.querySelector('dialog[open]'),'Recovery replaced draft without consent');await click('Stay on this page');check(field('marks-period-name')==='Local draft','Keep erased conflict');});
await scenario('pending save settles attempted route after commit and read',async()=>{await mount();await click('First');input('marks-period-name','Saved');holdWrite=true;await click('Save changes');await until(()=>writes.length===1);void router.navigate('/marks');await until(()=>document.querySelector('dialog[open]'));releaseWrite(respond({...rows[0],name:'Saved'}));await until(()=>document.body.innerText.includes('Marks destination'));check(writes.length===1,'Pending route duplicated write');});
await scenario('failed refresh reports saved warning and recovery does not repeat write',async()=>{await mount();await click('First');input('marks-period-name','Saved');failRead=true;await click('Save changes');await until(()=>writes.length===1&&document.body.innerText.includes('refresh required'));check(status().includes('could not be loaded'),'Missing warning feedback');check(button('Save changes')?.disabled,'Committed write can repeat');failRead=false;await click('Reload saved period');await until(()=>!document.body.innerText.includes('refresh required'));check(writes.length===1,'Recovery repeated write');});
await scenario('successful archive clears committed reason and hides current row',async()=>{await mount();await click('Closed');await openArchive();input(archiveReason,'Review completed');await click('Archive period');await until(()=>writes.length===1&&!!document.querySelector('[aria-label="Configured evaluation periods"]'));check(writes[0].body.reason==='Review completed','Archive reason absent');check(!document.querySelector('[aria-label="Configured evaluation periods"]')?.textContent?.includes('Closed'),'Archived row remained current');check(!!document.body.innerText.includes('Include archived periods'),'Archive visibility option missing');void router.navigate('/marks');await until(()=>document.body.innerText.includes('Marks destination'));});
await scenario('expired draft stays editable and cannot publish',async()=>{
  await mount();
  rows[0].opensAt=new Date(Date.now()-172800000).toISOString();
  rows[0].closesAt=new Date(Date.now()-86400000).toISOString();
  await click('First');
  await until(()=>document.body.innerText.includes('Set a future closing date'));
  check(button('Confirm and publish')?.disabled,'Expired draft allowed publishing');
  check(!document.querySelector<HTMLInputElement>('#marks-period-name')!.disabled,'Expired draft locked');
  check(writes.length===0,'Expired draft wrote changes');
});
await scenario('immediate opening requires confirmation and supports cancellation',async()=>{
  await mount();
  rows[0].opensAt=new Date(Date.now()-86400000).toISOString();
  await click('First');
  await until(()=>button('Confirm and publish')&&!button('Confirm and publish')!.disabled);
  await click('Confirm and publish');
  check(document.querySelector('dialog[open]')?.textContent?.includes('open mark entry immediately'),'Missing warning');
  await click('Cancel');
  check(writes.length===0,'Cancel published period');
  await click('Confirm and publish');
  await click('Publish and open');
  await until(()=>writes.length===1);
  check(writes[0].body.confirmImmediateOpen===true,'Missing explicit confirmation');
});
await scenario('review crossing opening and closing times never silently publishes',async()=>{
  await mount();
  await click('First');
  await until(()=>button('Confirm and publish')&&!button('Confirm and publish')!.disabled);
  await click('Confirm and publish');
  const realNow=Date.now;
  try {
    Date.now=()=>Date.parse(rows[0].opensAt);
    await click('Publish period');
    await until(()=>button('Publish and open'));
    check(writes.length===0,'Opening passed without a warning');
    Date.now=()=>Date.parse(rows[0].closesAt);
    await click('Publish and open');
    await until(()=>document.body.innerText.includes('Set a future closing date'));
    check(writes.length===0,'Expired during review but published');
  } finally { Date.now=realNow; }
});
await scenario('publication refuses changed saved configuration after review',async()=>{await mount();await click('First');await until(()=>button('Confirm and publish')&&!button('Confirm and publish')!.disabled);await click('Confirm and publish');rows[0]={...rows[0],name:'External edit'};await click('Publish period');await until(()=>document.body.innerText.includes('saved period changed'));check(writes.length===0,'Stale review published');check(field('marks-period-name')==='External edit','Latest configuration not installed');});
await scenario('failed conflict recovery retains draft and write block',async()=>{await mount();await click('First');input('marks-period-name','Local draft');failWrite=409;await click('Save changes');await until(()=>writes.length===1);failRead=true;await click('Review latest period');await until(()=>document.body.innerText.includes('Couldn’t reload period'));check(field('marks-period-name')==='Local draft','Failed recovery lost draft');check(button('Save changes')?.disabled,'Failed recovery unblocked write');check(writes.length===1,'Recovery repeated write');});
await scenario('expired Marks period offers formal closure and retains signed approval',async()=>{await mount('/marks/config',true,'CLOSED');const firstRow=[...document.querySelectorAll('tbody tr')].find(row=>row.querySelector('.card-value')?.textContent==='First');check(firstRow?.textContent?.includes('Deadline passed'),'Expired Marks list status is incorrect');await click('First');check(document.querySelector('.period-config-editor')?.textContent?.includes('Deadline passed'),'Expired Marks details use a different status');check(!document.getElementById('marks-period-reason'),'Closure form displayed by default');check(button('Close period')&&!button('Close period early'),'Expired Marks period offers early closure');await click('Close period');await until(()=>document.querySelector('dialog[open] #marks-period-reason'));input('marks-period-reason','Completed after review');const confirm=()=>[...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find(node=>node.textContent?.trim()==='Close period');check(confirm()?.disabled,'Acknowledgement not required');const acknowledgement=[...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(node=>node.parentElement?.textContent?.includes('closing this period will retire its unfinished tasks'));check(acknowledgement,'Missing conditional acknowledgement');acknowledgement!.click();failRead=true;await click('Close period');await until(()=>writes.length===1&&document.body.innerText.includes('refresh required'));check(writes[0].body.reason==='Completed after review'&&writes[0].body.previewToken==='preview-one'&&writes[0].body.acknowledgeUnfinished===true,'Signed closure payload changed');check(status().includes('could not be loaded'),'Closure committed warning missing');void router.navigate('/marks');await until(()=>document.body.innerText.includes('Marks destination'));});
await scenario('early closure opens on demand and discards only after confirmation', async()=>{
 await mount('/marks/config',true); await click('First');
 check(!document.querySelector('[aria-label="Closure preview"]')&&!document.getElementById('marks-period-reason'),'Closure is visible by default');
 check(!document.body.innerText.includes('Manage deadlines in Periods'),'Deadline shortcut remains');
 await click('Close period early'); await until(()=>document.querySelector('[aria-label="Closure preview"]'));
 check(document.querySelector('dialog[open]')?.contains(document.getElementById('marks-period-reason')),'Closure reason is outside modal');
 input('marks-period-reason','Keep this reason'); await click('Cancel');
 check(document.querySelectorAll('dialog[open]').length===2,'Missing discard modal'); await click('Keep editing');
 check(field('marks-period-reason')==='Keep this reason','Keep editing lost reason');
 await click('Cancel'); await click('Discard changes'); await until(()=>!document.querySelector('dialog[open]'));
 await click('Close period early'); await until(()=>document.getElementById('marks-period-reason'));
 check(field('marks-period-reason')==='','Discarded reason returned'); check(writes.length===0,'Cancel wrote changes');
});
await scenario('pending archive route settles after committed transition',async()=>{await mount();await click('Closed');await openArchive();input(archiveReason,'Reviewed');holdWrite=true;await click('Archive period');await until(()=>writes.length===1);void router.navigate('/marks');await until(()=>document.querySelector('dialog[open]'));releaseWrite(respond({...rows[2],lifecycleStatus:'ARCHIVED',effectiveStatus:'ARCHIVED'}));await until(()=>document.body.innerText.includes('Marks destination'));check(writes.length===1,'Pending archive repeated write');});
await scenario('failed pending save leaves route protected and draft visible',async()=>{await mount();await click('First');input('marks-period-name','Keep me');holdWrite=true;await click('Save changes');await until(()=>writes.length===1);void router.navigate('/marks');await until(()=>document.querySelector('dialog[open]'));releaseWrite(respond({detail:'Save failed'},500));await until(()=>document.querySelector('dialog[open]')?.textContent?.includes('Discard unsaved changes'));check(field('marks-period-name')==='Keep me','Failed write lost draft');await click('Stay on this page');check(!document.body.innerText.includes('Marks destination'),'Failed write escaped route');});
await scenario('archived committed row stays hidden after failed read recovery',async()=>{await mount();await click('Closed');await openArchive();input(archiveReason,'Reviewed');failRead=true;await click('Archive period');await until(()=>writes.length===1&&document.body.innerText.includes('refresh required'));failRead=false;await click('Reload saved period');await until(()=>!document.body.innerText.includes('refresh required'));await click('Back to Mark Entry Periods');await until(()=>!!document.querySelector('[aria-label="Configured evaluation periods"]'));check(!document.querySelector('[aria-label="Configured evaluation periods"]')?.textContent?.includes('Closed'),'Archived row returned to current list after recovery');check(writes.length===1,'Recovery repeated archive');});
await scenario('successful 409 recovery replaces only consented draft then permits fresh save',async()=>{await mount();await click('First');input('marks-period-name','Old local edit');failWrite=409;await click('Save changes');await until(()=>writes.length===1&&button('Save changes')?.disabled);rows[0]={...rows[0],name:'External edit'};failWrite=0;await click('Review latest period');await until(()=>document.querySelector('dialog[open]'));check(field('marks-period-name')==='Old local edit','Latest read replaced draft without consent');await click('Discard changes');await until(()=>field('marks-period-name')==='External edit'&&!document.querySelector('dialog[open]'));input('marks-period-name','Fresh edit');await click('Save changes');await until(()=>writes.length===2);check(writes[0].body.name==='Old local edit'&&writes[1].body.name==='Fresh edit','Retry replayed stale draft');await until(()=>status().includes('Period changes saved.'));});
await scenario('archive 409 recovery retains required reason rule and avoids stale replay',async()=>{await mount();await click('Closed');await openArchive();input(archiveReason,'Old reason');failWrite=409;await click('Archive period');await until(()=>writes.length===1&&button('Archive period')?.disabled);failRead=true;await click('Review latest period');await until(()=>document.body.innerText.includes('Couldn’t reload period'));check(button('Archive period')?.disabled,'Failed read unblocked archive');failRead=false;failWrite=0;await click('Review latest period');await until(()=>document.querySelector('dialog[open]'));await click('Stay on this page');check(button('Archive period')?.disabled&&writes.length===1,'Recovery cancellation unblocked archive or wrote');await click('Review latest period');await click('Discard changes');await until(()=>!document.querySelector('dialog[open]'));await openArchive();check(field(archiveReason)===''&&archiveConfirm()?.disabled,'Discarded reason still permits archive');input(archiveReason,'Fresh reason');check(writes.length===1,'Archive retried before final review');await click('Archive period');await until(()=>writes.length===2);check(writes[0].body.reason==='Old reason'&&writes[1].body.reason==='Fresh reason','Archive replayed stale reason');});
await scenario('recipient changes after preview remain labeled as an as-of estimate in final review',async()=>{await mount();await click('First');await until(()=>button('Confirm and publish')&&!button('Confirm and publish')!.disabled);recipientCount=3;await click('Confirm and publish');const review=document.querySelector('dialog[open]')?.textContent??'';check(review.includes('as of')&&review.includes('preview')&&review.includes('may create no tasks now'),'Zero-recipient review claims a current exact result');check(!review.includes('Publishing creates no tasks now'),'Zero notice is definitive');await click('Cancel');check(writes.length===0,'Recipient change cancel wrote');});
await scenario('same-route context change closes stale publication review without a write',async()=>{await mount('/marks/config?semester=1&period=1');await until(()=>field('marks-period-name')==='First'&&button('Confirm and publish')&&!button('Confirm and publish')!.disabled);await click('Confirm and publish');check(!!document.querySelector('dialog[open]'),'Publication review missing');void router.navigate('/marks/config?semester=1&period=2');await until(()=>field('marks-period-name')==='Second'&&!document.querySelector('dialog[open]'));check(writes.length===0,'Stale review published after context change');check(!document.body.innerText.includes('Recipient estimate as of'),'Old review survived new context');});

await scenario('period entrance filters paginates and retains list state after details',async()=>{
 await mount();check(!document.body.innerText.includes('Manage semesters'),'Semester shortcut remains');
 rows=[...Array.from({length:12},(_,i)=>makePeriod(i+1,`Period ${i+1}`)),makePeriod(13,'Archived example','ARCHIVED')];
 const select=document.querySelector('select')!;select.value='all';select.dispatchEvent(new Event('change',{bubbles:true}));
 await until(()=>document.body.innerText.includes('13 periods'));
 check(document.querySelectorAll('tbody tr').length===10,'List is not bounded');await click('Next');check(document.querySelectorAll('tbody tr').length===3,'Second page is wrong');
 await click('Period 11');await until(()=>field('marks-period-name')==='Period 11');await click('Back to Mark Entry Periods');check(document.body.innerText.includes('Page 2 of 2'),'Return lost page');
 input('evaluation-period-search','Archived example');await until(()=>document.querySelectorAll('tbody tr').length===1);check(document.body.innerText.includes('Archived example'),'Search lost archived row');check(writes.length===0,'List controls wrote data');
});

await scenario('large recipient preview paginates searches and filters without writes', async()=>{
 root?.unmount(); root=createRoot(document.getElementById('root')!); writes=[];
 const recipients=Array.from({length:125},(_,i)=>({studentId:i,matricNo:`PG${i}`,studentName:`Student ${i}`,programme:i%2?'Programme A':'Programme B',evaluatorId:i,evaluatorName:`Evaluator ${i}`,evaluatorRole:(i%2?'PANEL':'SUPERVISOR') as 'PANEL'|'SUPERVISOR',taskStatus:'NEW' as const}));
 const exclusions=Array.from({length:24},(_,i)=>({studentId:200+i,matricNo:`EX${i}`,studentName:`Excluded Student ${i}`,programme:'Computing',reason:i<23?'NOT_STARTED':'STAGE_MISMATCH'}));
 root.render(<MarkEntryRecipientPreview preview={{periodId:1,semesterId:7,generatedAt:'2026-11-02T14:00:00+08:00',recipients,exclusions,eligibility:{expectedStudents:126,excludedStudents:24,reasonCounts:{NOT_STARTED:23,STAGE_MISMATCH:1}},totals:{students:125,supervisor:63,panel:62,total:125,existing:0,new:125},missingAppointments:{supervisor:1,panel:0},missingAssignments:[{studentId:400,matricNo:'MS1',studentName:'Missing Supervisor Student',programme:'Computing',reason:'MISSING_SUPERVISOR_APPOINTMENT'}]}}/>);
 await until(()=>document.querySelectorAll('tbody tr').length===10);
 const tabs=[...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
 check(tabs.length===3&&tabs[0].getAttribute('aria-selected')==='true','Marking tasks must be the default of three tabs');
 check(tabs.map(tab=>tab.textContent?.trim()).join('|')==='Marking tasks (125)|Missing requirements (1)|Excluded students (24)','Tab counts do not describe their results');
 check(!document.body.innerText.includes('Excluded Student 0'),'Excluded rows appear in the task view');
 check(document.body.innerText.includes('Page 1 of 13'),'Missing preview pagination');
 await click('Next');check(document.body.innerText.includes('Page 2 of 13'),'Next page failed');
 const pageSize=document.querySelector<HTMLSelectElement>('nav[aria-label="Recipient task pagination"] select[aria-label="Rows per page"]')!;
 pageSize.value='25';pageSize.dispatchEvent(new Event('change',{bubbles:true}));
 await until(()=>document.querySelectorAll('tbody tr').length===25);
 check(document.body.innerText.includes('Page 1 of 5'),'Changing page size should reset the preview to page one');
 pageSize.value='10';pageSize.dispatchEvent(new Event('change',{bubbles:true}));
 await until(()=>document.querySelectorAll('tbody tr').length===10);
 const search=document.querySelector<HTMLInputElement>('[aria-label="Search recipients"]')!;
 search.id='preview-search-test'; input(search.id,'PG124');
 await until(()=>document.querySelectorAll('tbody tr').length===1);
 check(document.querySelector('tbody')?.textContent?.includes('Student 124'),'Search failed');
 check(![...document.querySelectorAll<HTMLButtonElement>('[role="tabpanel"]:not([hidden]) button')].some(control=>!control.disabled&&['Next','Previous'].includes(control.textContent?.trim()??'')),'Single-page results have enabled navigation');
 input(search.id,'no recipient matches');
 await until(()=>document.querySelector('[role="tabpanel"]:not([hidden]) [role="status"] h3')?.textContent==='No recipients match these filters.');
 check(!document.querySelector('[role="tabpanel"]:not([hidden]) table, [role="tabpanel"]:not([hidden]) nav'), 'Empty recipient preview exposes table or pagination');
 input(search.id,'');await until(()=>document.querySelectorAll('tbody tr').length===10);
 check(document.body.innerText.includes('Page 1 of 13'),'Clearing recipient search did not restore pagination');
 const role=document.querySelector<HTMLButtonElement>('[aria-label="Preview evaluator role"]');
 check(role,'Missing role filter'); role!.click(); await wait();
 const option=[...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node=>node.textContent?.trim()==='Panel');
 check(option,'Missing Panel option'); option!.click();await until(()=>document.body.innerText.includes('Page 1 of 7 · 62 tasks'));
 check([...document.querySelectorAll('tbody tr')].every(row=>row.textContent?.includes('Panel')),'Role filter failed');
 tabs[0].focus(); tabs[0].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
 await until(()=>tabs[1].getAttribute('aria-selected')==='true');
 check(document.activeElement===tabs[1],'Keyboard navigation did not move tab focus');
 check(document.body.innerText.includes('Missing Supervisor Student')&&!document.body.innerText.includes('Excluded Student 0'),'Missing requirements mix with exclusions');
 tabs[2].click(); await until(()=>tabs[2].getAttribute('aria-selected')==='true');
 check(document.querySelector('[role="tabpanel"]:not([hidden]) a')?.getAttribute('href')?.endsWith('?semester=7'),'Project Stages link lost the period semester');
 const groups=[...document.querySelectorAll<HTMLDetailsElement>('[role="tabpanel"] details')];
 check(groups.length===2&&groups.every(group=>!group.open),'Exclusions should start collapsed and grouped by reason');
 check(groups[0].querySelector('summary')?.textContent?.includes('23 students'),'Reason summary lost the student count');
 groups[0].querySelector('summary')!.click(); await wait();
 check(groups[0].querySelectorAll('li').length===10&&document.body.innerText.includes('Page 1 of 3'),'Exclusion group is not bounded to ten rows');
 check(document.body.innerText.split('Check Project Stages if the student should be taking RP1.').length===2,'Reason guidance is repeated for individual students');
 [...groups[0].querySelectorAll<HTMLButtonElement>('button')].find(control=>control.textContent?.trim()==='Next')!.click();
 await until(()=>document.body.innerText.includes('Page 2 of 3'));
 const excludedSearch=document.querySelector<HTMLInputElement>('[aria-label="Search excluded students"]')!;
 excludedSearch.id='excluded-search-test'; input(excludedSearch.id,'EX23');
 await until(()=>document.querySelectorAll('[role="tabpanel"] details').length===1);
 check(document.body.innerText.includes('Different project stage')&&!document.body.innerText.includes('Project not started'),'Search failed across exclusion reasons');
 tabs[0].click(); await until(()=>tabs[0].getAttribute('aria-selected')==='true');
 check(document.body.innerText.includes('Page 1 of 7 · 62 tasks'),'Switching tabs lost the marking task filter');
 check(writes.length===0,'Preview wrote changes');
});

document.getElementById('test-results')!.textContent=JSON.stringify(results);parent.postMessage({type:'period-fixture-results',results},location.origin);



