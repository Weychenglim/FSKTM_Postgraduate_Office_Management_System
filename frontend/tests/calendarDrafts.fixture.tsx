import { pickDate } from './datePickerFixture';
import React, {useState} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {createMemoryRouter, createBrowserRouter, RouterProvider} from 'react-router';
import {TimelineManagement} from '../src/components/TimelineManagement';
import {RecordPage} from '../src/components/RecordPage';
import {SessionExitProvider} from '../src/components/SessionExit';
import {DraftNavigationGuard} from '../src/components/DraftNavigationGuard';
const results:{name:string;error?:string}[]=[];
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const pause=()=>new Promise(resolve=>setTimeout(resolve,15));
const until=async(fn:()=>unknown)=>{for(let i=0;i<120;i++){if(fn())return;await pause();}throw Error('Timeout '+document.body.textContent?.slice(-600));};
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(n=>!n.closest('[hidden]')&&n.textContent?.trim()===label);
const click=async(label:string)=>{check(button(label),'Missing '+label);button(label)!.click();await pause();};
const change=async(selector:string,value:string)=>{const n=document.querySelector<HTMLInputElement|HTMLTextAreaElement>(selector)!;check(n,'Missing '+selector);Object.getOwnPropertyDescriptor(n instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));await pause();};
const title='form input[type="text"]';
const semester={id:2,code:'2026-2027-S1',academicSession:'2026/2027',term:'SEMESTER_I',label:'Semester I 2026/2027',startsOn:'2026-10-01',endsOn:'2027-03-01',lifecycleStatus:'ACTIVE',effectiveStatus:'ACTIVE'};
const entry={id:5,action:'Student / Supervisor',level:'P1',title:'Research checkpoint',detail:'Research checkpoint',step:1,deadlineStart:'2026-10-20',deadlineEnd:'2026-10-30',targetRoles:['STUDENT'],status:'Active',operationalPeriodId:null as number|null};
const timeline={available:true,semester:'Semester I',session:'2026/2027',levels:[{level:'P1',entries:[entry]}],publication:{publishedAt:null,publishedCount:5,hasUnpublishedChanges:true,reviewToken:'publish-review'}};
let root:Root|undefined,router:ReturnType<typeof createMemoryRouter>|undefined;
let lastPayload:Record<string,unknown>={};
let previewWorkbook: FormDataEntryValue | null = null;
let previewSize=1;
let linkedReview=false;
let previewWarnings=true;
let publishStatus=200;
let writes=0,fail=false,hold=false,readFail=false,previewFail=false,templateFailures=0,templateHold=false,templateReleases:((response:Response)=>void)[]=[],release:(()=>void)|undefined,signouts=0;
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin);
 const path=url.pathname;
 if(path.endsWith('/academics/semesters/'))return Response.json([semester, {...semester,id:3,code:'2026-2027-S2',label:'Semester II 2026/2027',term:'SEMESTER_II',lifecycleStatus:'DRAFT',effectiveStatus:'DRAFT'}]);
 if(path.endsWith('/timeline/active/'))return readFail&&writes?Response.json({error:'Refresh unavailable.'},{status:500}):Response.json({...timeline,semesterId:Number(url.searchParams.get('semesterId'))});
 if(path.endsWith('/timeline/audit-logs/'))return Response.json({logs:[],total:0});
 if(path.endsWith('/upload/preview/')){
  const body=init.body as FormData, mode=body.get('mode');
  previewWorkbook = body.get('file');
  const rows=Array.from({length:previewSize},(_,index)=>({...entry,step:index+1,position:index+1,title:`Import event ${index+1}`,marksPeriodId:null}));
  const result={mode,existingCount:5,resultingCount:mode==='ADD'?5+previewSize:previewSize,importedCount:previewSize,rows,warnings:previewWarnings?['Review replacement']:[],requiresAcknowledgement:previewWarnings,previewToken:'reviewed-token'};
  if(previewFail)return Response.json({error:'Fixture preview failed.'},{status:500});
  if(!linkedReview)return Response.json(result);
  if(!body.has('linkChoices'))return Response.json({...result,previewToken:null,resultingCount:null,
   linkReviewToken:'linked-review-token',availableLinkRows:[1],linkConflicts:[
    {...entry,entryId:22,title:'Supervisor applications',periodName:'Supervisor intake',operationalPeriodId:19,deadlineEnd:'2026-10-28'},
    {...entry,entryId:23,title:'Past panel event',periodName:'Panel window',operationalPeriodId:20},
   ]});
  check(body.get('linkReviewToken')==='linked-review-token','Link choices lost their review token');
  check(body.get('linkChoices')===JSON.stringify({22:'keep-dates:1',23:'keep'}),'Incorrect link choices');
  return Response.json({...result,carriedCount:1,resultingCount:2,rows:[{...rows[0],deadlineEnd:'2026-10-28'},{...entry,position:2,step:2,title:'Past panel event'}]});
 }
 if(path.endsWith('/timeline/publish/')){writes++;lastPayload=JSON.parse(init.body as string);return Response.json(publishStatus===200?timeline:{error:'Calendar changed. Reload and review.'},{status:publishStatus});}
 if(path.endsWith('/timeline/template/')){check(url.search==='?semesterId=2','Wrong template semester');if(templateHold)return new Promise<Response>(resolve=>templateReleases.push(resolve));if(templateFailures-->0)return Response.json({error:'Template unavailable.'},{status:500});return new Response(new Blob(['fixture workbook']),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}});}
 if(path.endsWith('/timeline/upload/')||path.includes('/timeline/entries/')){
  if(typeof init.body==='string')lastPayload=JSON.parse(init.body);
  writes++;if(hold)await new Promise<void>(r=>release=r);
  if(fail)return Response.json({error:'Fixture mutation failed.'},{status:500});
  if(path.endsWith('/upload/')){check(init.body instanceof FormData&&init.body.get('previewToken')==='reviewed-token','Signed preview missing');check((init.body as FormData).get('acknowledgeWarnings')==='true','Warning acknowledgement missing from upload');return Response.json({timeline,importedCount:1});}
  return Response.json(entry);
 }
 throw Error('Unexpected HTTP '+path);
};
async function mount(nested=false,browser=false, path='/?semester=2'){root?.unmount();router?.dispose();sessionStorage.clear();writes=signouts=0;previewSize=1;fail=hold=readFail=previewFail=templateHold=false;templateFailures=0;templateReleases=[];release=undefined;
 publishStatus=200;linkedReview=false;previewWarnings=true;
 const calendar=<TimelineManagement onBack={()=>{}} onManageSemesters={()=>{}}/>;
 const content=<SessionExitProvider scopeKey="fixture">{exit=><><button onClick={()=>exit(()=>{signouts++;})}>Sign out</button>{nested?<RecordPage title="Calendar parent" backLabel="Back" onBack={()=>{}}>{calendar}</RecordPage>:calendar}</>}</SessionExitProvider>;
 const routes=[{path:'/',element:content},{path:'/other',element:<p>Destination</p>}];
 if(browser){history.replaceState(null,'','/other');router=createBrowserRouter(routes);await router.navigate(path);}else router=createMemoryRouter(routes,{initialEntries:['/other',path],initialIndex:1});
 root=createRoot(document.getElementById('root')!);root.render(<React.StrictMode><RouterProvider router={router}/></React.StrictMode>);await until(()=>path.includes('semester=99') ? document.body.textContent?.includes('Semester unavailable') : path.includes('view=history') ? document.querySelector<HTMLSelectElement>('[aria-label="Semester context"] select')?.value : button('Add events')&&!button('Add events')!.disabled);
}
async function open(){await click('Add events');await until(()=>document.querySelector(title));}
async function fill(){await change(title,'Keep calendar draft');await pickDate('add-timeline-start','2026-10-21');await pickDate('add-timeline-end','2026-10-22');await pause();}
async function file(){if(button('Change file'))await click('Change file');await click('Import from Excel');const n=document.querySelector<HTMLInputElement>('input[type=file]')!;const data=new DataTransfer();data.items.add(new File(['fixture'],'calendar.xlsx'));n.files=data.files;n.dispatchEvent(new Event('change',{bubbles:true}));await pause();}
async function verifyRetainedWorkbook() {
  check(document.querySelector('dialog[open]')?.textContent?.includes('calendar.xlsx'), 'Selected filename disappeared');
  previewWorkbook = null;
  await preview();
  const sent = previewWorkbook as FormDataEntryValue | null;
  check(sent instanceof File && sent.name === 'calendar.xlsx' && await sent.text() === 'fixture', 'Preview lost the original workbook');
}
async function preview(){await click('Preview import');await until(()=>button('Import 1 event'));check(button('Import 1 event')!.disabled,'Warnings did not gate import');document.querySelector<HTMLInputElement>('[aria-label="Import preview"] input')!.click();await pause();}
const unload=()=>{const event=new Event('beforeunload',{cancelable:true});window.dispatchEvent(event);return event.defaultPrevented;};
async function scenario(name:string,run:()=>Promise<void>){try{await run();results.push({name});}catch(e){results.push({name,error:String(e)});}}
async function replacement(){if(button('Change file'))await click('Change file');const select=document.querySelector<HTMLSelectElement>('select[aria-label="Import action"]')!;select.value='REPLACE';select.dispatchEvent(new Event('change',{bubbles:true}));await pause();}
await scenario('Calendar links restore the semester and view, including Back', async () => {
 await mount(false,false,'/?semester=3&view=history');
 const view=()=>document.querySelector('[aria-label="Calendar views"] button[aria-pressed="true"]')?.textContent?.trim();
 const query=()=>new URLSearchParams(router!.state.location.search);
 check(view()==='History','Copied Calendar link did not open History');
 check(document.querySelector<HTMLSelectElement>('[aria-label="Semester context"] select')?.value==='3','Copied Calendar link did not select semester 3');
 await click('Entries');
 check(query().get('view')==='entries'&&query().get('semester')==='3','Entries link lost the view or semester');
 const semesterSelect=document.querySelector<HTMLSelectElement>('[aria-label="Semester context"] select')!;
 semesterSelect.value='2';semesterSelect.dispatchEvent(new Event('change',{bubbles:true}));await pause();
 check(query().get('view')==='entries'&&query().get('semester')==='2','Changing semester lost the selected view');
 await router!.navigate(-1);await pause();
 check(query().get('semester')==='3', 'Back did not restore semester: '+query());
 await router!.navigate(-1);await pause();
 check(view()==='History', 'Back did not restore History: '+query());
 await mount(false,false,'/?semester=99&view=unsupported');
 check(document.querySelector<HTMLSelectElement>('[aria-label="Semester context"] select')?.value==='','Invalid link selected another semester');
 check(query().get('semester')==='99','Explicit unavailable semester was replaced');
 await mount(false,false,'/');
 check(new URLSearchParams(router!.state.location.search).get('semester')==='2','Default semester is missing from copied link');
});
await scenario('Add is default; one replacement confirmation covers warnings and resets per file',async()=>{
 await mount();await open();await file();check(document.querySelector<HTMLSelectElement>('select[aria-label="Import action"]')?.value==='ADD','Import default is destructive');await replacement();await click('Preview import');await until(()=>button('Import 1 event'));
 check(document.body.textContent?.includes('5 in current draft · 1 after import'),'Replacement counts missing');
 const checks=()=>[...document.querySelectorAll<HTMLInputElement>('[aria-label="Import preview"] input[type=checkbox]')];
 const table=document.querySelector('[aria-label="Events to import"]')!;
 check(checks().length===1&&button('Import 1 event')!.disabled,'Expected one required confirmation');
 check(!!(table.compareDocumentPosition(checks()[0])&Node.DOCUMENT_POSITION_FOLLOWING),'Confirmation should appear after the events');
 check(checks()[0].closest('label')?.textContent?.includes('reviewed the warnings and want to replace'),'Confirmation must cover both actions');
 checks()[0].click();await pause();check(!button('Import 1 event')!.disabled,'Reviewed replacement blocked');
 previewWarnings=false;await file();await click('Preview import');await until(()=>button('Import 1 event'));check(checks().length===1&&!checks()[0].checked&&button('Import 1 event')!.disabled,'Replacement still needs confirmation without warnings');
 await click('Change file');const mode=document.querySelector<HTMLSelectElement>('select[aria-label="Import action"]')!;mode.value='ADD';mode.dispatchEvent(new Event('change',{bubbles:true}));await pause();
 await click('Preview import');await until(()=>button('Import 1 event'));check(checks().length===0&&!button('Import 1 event')!.disabled,'An add without warnings needs no confirmation');
 check(writes===0,'Review mutated calendar');
});
await scenario('Changing import intent invalidates the preview',async()=>{await mount();await open();await file();await preview();await replacement();check(!document.querySelector('[aria-label="Import preview"]'),'Old add preview survived replacement mode');check(!!button('Preview import'),'Fresh preview unavailable');});
await scenario('Linked replacement requires a decision for each event and explicit window dates',async()=>{
 await mount();linkedReview=true;await open();await file();await replacement();await click('Preview import');
 await until(()=>button('Review replacement'));
 check(button('Review replacement')!.disabled&&!button('Import 1 event'),'Unresolved links enabled import');
 check(!button('Browse File')&&!button('Download template')&&!button('Create one event'),'Upload controls remain on linked review');
 const help=document.querySelector<HTMLElement>('summary[aria-label="Why review linked events?"]')!;
 const details=help.closest('details')!;
 check(!details.open&&!document.querySelector('[aria-label="Date comparison"]'),'Optional guidance or comparison is shown before a choice');
 help.click();await pause();
 check(details.open&&details.textContent?.includes('keep those links'),'Linked-event help did not open');
 help.click();await pause();
 check(!details.open,'Linked-event help did not close');
 const choose=async(id:number,value:string)=>{const select=document.querySelector<HTMLSelectElement>(`#linked-event-${id}-choice:is(select), select[data-linked-event="${id}"]`)!;check(select,'Missing linked event choice');select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));await pause();};
 await choose(23,'1');
 check(!document.querySelector('[aria-label="Date comparison"]'),'Matching dates displayed a conflict panel');
 await choose(23,'keep');
 const trigger=document.querySelector<HTMLButtonElement>('button[aria-label="Calendar event to use for Supervisor applications"]')!;
 check(trigger.textContent?.trim().match(/^(Choose|Select) an option$/),'Empty field should show a placeholder');
 trigger.click();
 await until(()=>document.querySelector('[role="listbox"] [role="option"]'));
 const options=[...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
 check(options.length===2&&options.some(option=>option.textContent?.includes('Keep existing event')),'The list should contain only actionable choices');
 options.find(option=>option.textContent?.includes('Import event 1'))!.click();await pause();
 check(button('Review replacement')!.disabled,'Different dates lacked confirmation');
 check(document.querySelector('a[href="/dashboard/periods?semester=2&manage=window#operational-period-19"]'),'Missing direct Manage period link');
 const comparison=document.querySelector('[aria-label="Date comparison"]');
 check(comparison?.querySelector('time[datetime="2026-10-28"]')&&comparison.querySelector('time[datetime="2026-10-30"]'),'Date comparison missing');
 document.querySelector<HTMLInputElement>('#keep-window-dates-22')!.click();await pause();
 await click('Review replacement');await until(()=>button('Import 1 event'));
 check(writes===0&&document.body.textContent?.includes('Past panel event'),'Review wrote data or omitted the carried event');
 check(document.body.textContent?.includes('2 after import'),'Kept event missing from final count');
 check(!document.querySelector('[aria-label="Linked events to review"]')&&!button('Browse File')&&!button('Download template'),'Previous stages remain on final review');
 await until(()=>document.querySelector('dialog[open] h2')===document.activeElement);
 await click('Back');
 check(document.querySelector<HTMLInputElement>('#keep-window-dates-22')?.checked,'Back lost the date confirmation');
 check(document.querySelector<HTMLSelectElement>('select[data-linked-event="23"]')?.value==='keep','Back lost the carried event choice');
 await click('Review replacement');await until(()=>button('Import 1 event'));
 check(!document.querySelector<HTMLInputElement>('[aria-label="Import preview"] input')?.checked,'Returning to final review retained old import consent');
});
await scenario('Published calendar hides publishing until another change exists',async()=>{
 const original={...timeline.publication};
 try {
  Object.assign(timeline.publication,{publishedAt:'2026-11-08T08:00:00Z',hasUnpublishedChanges:false});
  await mount();check(!button('Publish calendar'),'Published calendar still offers publishing');check(document.querySelector('[role=status]')?.textContent==='Published','Published state missing');
  Object.assign(timeline.publication,{hasUnpublishedChanges:true});
  await mount();check(button('Publish calendar')&&!button('Publish calendar')!.disabled,'New changes cannot be published');check(document.querySelector('[role=status]')?.textContent?.trim().toLowerCase()==='unpublished','Draft state missing');
  check(writes===0,'Viewing publication state mutated data');
 } finally {Object.assign(timeline.publication,original);}
});
await scenario('Publish reviews exact semester/counts and cancel is read only',async()=>{
  await mount();await click('Publish calendar');await until(()=>document.querySelector('dialog[open]'));
  const review = document.querySelector('dialog[open]')?.textContent;
  check(review?.includes('1 draft event will be published.') && review.includes('5 currently published events will be replaced.'), 'Publication review missing counts');
  await click('Cancel');check(writes===0,'Cancel published');await click('Publish calendar');await pause();
  const confirm=document.querySelector<HTMLButtonElement>('dialog[open] button[type=submit]')!;
  confirm.click();confirm.click();await until(()=>writes===1&&!document.querySelector('dialog[open]'));
  check(lastPayload.semesterId===2&&lastPayload.reviewToken==='publish-review','Wrong publication review submitted');
});
await scenario('Stale publication retains review and cannot retry without reload',async()=>{await mount();publishStatus=409;await click('Publish calendar');await until(()=>document.querySelector('dialog[open]'));document.querySelector<HTMLButtonElement>('dialog[open] button[type=submit]')!.click();await until(()=>document.querySelector('dialog[open]')?.textContent?.includes('Calendar changed'));check(!document.querySelector<HTMLButtonElement>('dialog[open] button[type=submit]') || document.querySelector<HTMLButtonElement>('dialog[open] button[type=submit]')!.disabled,'Stale publish can retry');check(writes===1,'Unexpected publish retry');});
await scenario('Clean and reverted local exits are quiet',async()=>{await mount();await open();await click('Cancel');check(!document.querySelector('dialog[open]'),'Clean prompted');await open();await change(title,'Temporary');await change(title,'');check(!unload(),'Reverted unload blocked');await click('Cancel');check(!document.querySelector('dialog[open]'),'Reverted prompted');});
await scenario('Both methods survive switching and local Keep; discard clears both',async()=>{await mount();await open();await fill();await file();await click('Create one event');check(document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft','Switch lost create');await click('Cancel');await click('Keep editing');await click('Import from Excel');check(document.body.textContent?.includes('calendar.xlsx'),'Keep lost file');await click('Cancel');await click('Discard changes');await open();check(document.querySelector<HTMLInputElement>(title)?.value==='','Discard resurrected create');await click('Import from Excel');check(!document.body.textContent?.includes('calendar.xlsx'),'Discard resurrected file');});
await scenario('Import preview has one primary action and paginates long workbooks',async()=>{await mount();await open();await file();previewSize=23;await click('Preview import');await until(()=>button('Import 23 events'));check(!button('Preview import'),'Preview action remains after review');const region=()=>document.querySelector('[aria-label="Events to import"]')!;check(region().querySelectorAll('tbody tr').length===10,'Preview is not limited to ten rows');check(region().textContent?.includes('Research Project 1 (P1)')&&!region().textContent?.includes('Calendar only')&&!region().textContent?.includes('Schedule source'),'Unclear category or schedule labels');await click('Next');check(region().textContent?.includes('Import event 11'),'Second page missing');await click('Next');check(region().querySelectorAll('tbody tr').length===3&&button('Next')!.disabled,'Last page incorrect');await click('Previous');check(region().querySelectorAll('tbody tr').length===10,'Previous page incorrect');await click('Change file');await click('Clear Selected File');check(!document.querySelector('[aria-label="Import preview"]')&&button('Preview import')!.disabled,'File clearing retained old preview');check(writes===0,'Review wrote calendar data');});
await scenario('Responsible parties are independent of audience and survive create/edit payloads',async()=>{
 await mount();await open();await fill();await change('#timeline-responsible-create','   ');check(button('Create event')!.disabled,'Blank responsibility accepted');await change('#timeline-responsible-create','Office Staff');await click('Create event');await until(()=>writes===1);check(lastPayload.action==='Office Staff'&&JSON.stringify(lastPayload.targetRoles)==='["STUDENT"]','Create conflated responsibility and audience');
 await mount();await click('Entries');await click('Edit event');await until(()=>document.querySelector('#timeline-responsible-edit'));check(document.querySelector<HTMLInputElement>('#timeline-responsible-edit')!.value==='Student / Supervisor','Saved responsibility missing in editor');await change('#timeline-responsible-edit','Office Staff');await click('Save Changes');await until(()=>writes===1);check(lastPayload.action==='Office Staff'&&JSON.stringify(lastPayload.targetRoles)==='["STUDENT"]','Edit lost responsibility or changed audience');
});
await scenario('Create commit retains import; clears only create and shows completion',async()=>{await mount();await open();await fill();await file();await click('Create one event');await click('Create event');await until(()=>writes===1);await pause();check(button('Preview import')&&document.body.textContent?.includes('calendar.xlsx'),'Create commit lost import');check(document.querySelector('dialog[open] [role="status"]')?.textContent?.includes('created'),'Completion hidden behind retained import');await click('Create one event');check(document.querySelector<HTMLInputElement>(title)?.value==='','Committed create remained');});
await scenario('Import commit retains create; clears only import and shows completion',async()=>{await mount();await open();await fill();await file();await preview();await click('Import 1 event');await until(()=>writes===1);await pause();check(document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft'&&button('Create event'),'Import commit lost create');check(document.querySelector('dialog[open] [role="status"]')?.textContent?.includes('Import completed'),'Completion hidden behind retained create');await click('Import from Excel');check(!button('Import 1 event')&&!document.body.textContent?.includes('calendar.xlsx'),'Committed import remained');});
await scenario('Refresh failure after create lets a retained import retry without losing its draft',async()=>{
 await mount();await open();await fill();await file();await click('Create one event');readFail=true;await click('Create event');
 await until(()=>document.querySelector('dialog[open] [role="status"]')?.textContent?.includes('could not be loaded'));
 check(button('Preview import')&&document.body.textContent?.includes('calendar.xlsx'),'Refresh failure lost remaining draft');
 readFail=false;await click('Retry refresh');await until(()=>document.body.textContent?.includes('Latest calendar loaded.'));
 check(button('Preview import')&&document.body.textContent?.includes('calendar.xlsx'),'Refresh retry cleared the import draft');
 check(writes===1,'Refresh retry repeated the create');
});
await scenario('Standalone route and synthetic native unload protect draft',async()=>{await mount();await open();await fill();check(unload(),'Dirty synthetic unload not cancelled');void router!.navigate('/other');await until(()=>button('Stay on this page'));check(router!.state.location.pathname==='/','Route escaped');await click('Stay on this page');check(document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft','Stay lost draft');void router!.navigate('/other');await until(()=>button('Discard changes'));await click('Discard changes');await until(()=>router!.state.location.pathname==='/other');});
await scenario('Actual browser Back retains pending route until discard',async()=>{await mount(false,true);await open();await fill();history.back();await until(()=>button('Stay on this page'));await click('Stay on this page');check(location.pathname==='/','Back escaped');history.back();await until(()=>button('Discard changes'));await click('Discard changes');await until(()=>location.pathname==='/other');});
await scenario('Nested RecordPage owns exactly one blocker',async()=>{await mount(true);await open();await fill();void router!.navigate('/other');await until(()=>button('Stay on this page'));check(router!.state.blockers.size===1,'Duplicate blocker under RecordPage');await click('Stay on this page');check(unload(),'Parent lost child protection');});
for(const failed of [false,true])await scenario('Pending create route '+(failed?'failure retains':'success proceeds'),async()=>{await mount();await open();await fill();hold=true;fail=failed;await click('Create event');await until(()=>release);void router!.navigate('/other');await until(()=>document.body.textContent?.includes('Saving changes'));check(unload(),'Pending unload escaped');release!();if(failed){await until(()=>document.body.textContent?.includes('Fixture mutation failed.'));check(router!.state.location.pathname==='/'&&document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft','Failed write escaped/lost input');await click('Stay on this page');}else await until(()=>router!.state.location.pathname==='/other');check(writes===1,'Repeated create');});
await scenario('Failed import retains both inputs and requires new preview',async()=>{await mount();await open();await fill();await file();await preview();fail=true;await click('Import 1 event');await until(()=>document.body.textContent?.includes('Fixture mutation failed.'));check(document.body.textContent?.includes('calendar.xlsx')&&!button('Import 1 event'),'Failed import erased file or reused token');await click('Create one event');check(document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft','Failed import lost create');});
await scenario('Template retry replaces its error with prepared context and retains import file',async()=>{await mount();await open();await file();templateFailures=1;await click('Download template');await until(()=>document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Template unavailable.'));await click('Download template');await until(()=>[...document.querySelectorAll('dialog[open] [role="status"]')].some(node=>node.textContent?.includes('Timeline template prepared. Your browser will handle the download.')));check(!document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Template unavailable.'),'Stale template error remains');await verifyRetainedWorkbook();check(writes===0,'Template retry wrote academic data');});
await scenario('Template preparation preserves unrelated preview error',async()=>{await mount();await open();await file();previewFail=true;await click('Preview import');await until(()=>document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Fixture preview failed.'));await click('Download template');await until(()=>[...document.querySelectorAll('dialog[open] [role="status"]')].some(node=>node.textContent?.includes('Timeline template prepared. Your browser will handle the download.')));check(document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Fixture preview failed.'),'Template preparation cleared preview error');previewFail=false;await verifyRetainedWorkbook();check(writes===0,'Template preparation wrote academic data');});
await scenario('Pending template survives file selection change',async()=>{await mount();await open();await file();templateHold=true;await click('Download template');await until(()=>templateReleases.length===1);await click('Clear Selected File');templateReleases.shift()!(new Response(new Blob(['fixture workbook'])));await until(()=>[...document.querySelectorAll('dialog[open] [role="status"]')].some(node=>node.textContent?.includes('Timeline template prepared. Your browser will handle the download.')));check(!button('Clear Selected File') && !document.body.textContent?.includes('calendar.xlsx'),'File clear did not stick');check(writes===0,'Template request wrote academic data');});
await scenario('Latest template request owns feedback after older response',async()=>{await mount();await open();await file();templateHold=true;await click('Download template');await click('Download template');await until(()=>templateReleases.length===2);const first=templateReleases.shift()!,second=templateReleases.shift()!;second(Response.json({error:'Newest template failed.'},{status:500}));await until(()=>document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Newest template failed.'));first(new Response(new Blob(['stale workbook'])));await pause();check(document.querySelector('dialog[open] [role="alert"]')?.textContent?.includes('Newest template failed.'),'Older success displaced newer failure');check(![...document.querySelectorAll('dialog[open] [role="status"]')].some(node=>node.textContent?.includes('Timeline template prepared.')),'Older template claimed completion');check(writes===0,'Template requests wrote academic data');});
await scenario('Committed refresh failure closes draft and Retry never mutates',async()=>{await mount();await open();await fill();readFail=true;await click('Create event');await until(()=>button('Retry'));check(!document.querySelector('form input[type=text]'),'Committed create repeatable');check(document.body.textContent?.includes('created')&&document.body.textContent?.includes('could not'),'Missing committed refresh warning');await click('Retry');check(writes===1,'Retry repeated mutation');});
await scenario('Linked event metadata remains editable and dates remain owned by window',async()=>{
 entry.operationalPeriodId=7;
 try {await mount();await click('Entries');await click('Edit event');await until(()=>document.querySelector(title));
 const dates=[...document.querySelectorAll<HTMLButtonElement>('#edit-timeline-start, #edit-timeline-end')];
 check(dates.length===2&&dates.every(n=>n.disabled),'Linked dates are editable');
 const link=[...document.querySelectorAll<HTMLAnchorElement>('dialog a')].find(n=>n.textContent==='Manage window');
 check(link?.getAttribute('href')==='/dashboard/periods?semester=2&manage=window#operational-period-7','Wrong direct window link');
 check(!button('Extend the deadline'),'Linked extension button remains');
 await change(title,'Updated linked title');await click('Save Changes');await until(()=>writes===1);
 check(lastPayload.title==='Updated linked title'&&!('deadlineStart' in lastPayload)&&!('deadlineEnd' in lastPayload),'Linked edit sent dates or lost metadata');
 } finally {entry.operationalPeriodId=null;}
});
await scenario('Unlinked extension uses one save with a required reason',async()=>{
 await mount();await click('Entries');await click('Edit event');await until(()=>document.querySelector(title));
 check(!button('Extend the deadline'),'Separate extension button remains');
 await pickDate('edit-timeline-end','2026-11-02');
 await until(()=>document.querySelector('textarea[maxlength="2000"]'));
 check(button('Save Changes')?.disabled,'Extension without reason is enabled');
 await change('textarea[maxlength="2000"]','Additional presentation sessions');
 await click('Save Changes');await until(()=>writes===1);
 check(lastPayload.extensionReason==='Additional presentation sessions'&&lastPayload.expectedDeadlineEnd==='2026-10-30'&&lastPayload.deadlineEnd==='2026-11-02','Extension did not use atomic reason/date save');
});
await scenario('Standalone edit route, reversion and sign out are protected',async()=>{await mount();await click('Entries');await click('Edit event');await until(()=>document.querySelector(title));await change(title,'Edited');check(unload(),'Edit unload escaped');void router!.navigate('/other');await until(()=>button('Stay on this page'));await click('Stay on this page');await click('Sign out');await until(()=>button('Stay signed in'));await click('Stay signed in');check(signouts===0,'Signout escaped');await change(title,'Research checkpoint');check(!unload(),'Reverted edit blocked');await click('Cancel');});
await scenario('Add draft blocks sign out and keeps both methods',async()=>{await mount();await open();await fill();await file();await click('Sign out');await until(()=>button('Stay signed in'));await click('Stay signed in');check(signouts===0,'Signout escaped');check(document.querySelector<HTMLInputElement>(title)?.value==='Keep calendar draft'&&document.body.textContent?.includes('calendar.xlsx'),'Signout stay lost drafts');});
for(const failed of [false,true])await scenario('Pending edit route '+(failed?'failure retains':'success proceeds'),async()=>{await mount();await click('Entries');await click('Edit event');await until(()=>document.querySelector(title));await change(title,'Edited');hold=true;fail=failed;await click('Save Changes');await until(()=>release);void router!.navigate('/other');await until(()=>document.body.textContent?.includes('Saving changes'));release!();if(failed){await until(()=>document.body.textContent?.includes('Fixture mutation failed.'));check(router!.state.location.pathname==='/'&&document.querySelector<HTMLInputElement>(title)?.value==='Edited','Failed edit escaped/lost input');await click('Stay on this page');}else await until(()=>router!.state.location.pathname==='/other');check(writes===1,'Repeated edit');});
for(const failed of [false,true])await scenario('Pending import route '+(failed?'failure retains':'success proceeds'),async()=>{await mount();await open();await file();await preview();hold=true;fail=failed;await click('Import 1 event');await until(()=>release);void router!.navigate('/other');await until(()=>document.body.textContent?.includes('Saving changes'));release!();if(failed){await until(()=>document.body.textContent?.includes('Fixture mutation failed.'));check(router!.state.location.pathname==='/'&&document.body.textContent?.includes('calendar.xlsx'),'Failed import escaped/lost file');await click('Stay on this page');}else await until(()=>router!.state.location.pathname==='/other');check(writes===1,'Repeated import');});
await scenario('Clean sibling releases router blocker on draft handoff',async()=>{root?.unmount();router?.dispose();const warnings:string[]=[];const warn=console.warn;console.warn=(...parts)=>{warnings.push(parts.join(' '));warn(...parts);};try{function Handoff(){const [second,setSecond]=useState(false);return <><button onClick={()=>setSecond(true)}>Handoff</button><DraftNavigationGuard dirty={second}/><DraftNavigationGuard dirty={!second}/></>;};router=createMemoryRouter([{path:'/',element:<Handoff/>},{path:'/other',element:<p>Destination</p>}],{initialEntries:['/']});root=createRoot(document.getElementById('root')!);root.render(<RouterProvider router={router}/>);await until(()=>button('Handoff'));await pause();await click('Handoff');void router.navigate('/other');await until(()=>button('Stay on this page'));check(router.state.location.pathname==='/','Clean sibling blocker let navigation through');check(!warnings.some(message=>message.includes('one blocker')),'Competing router blockers during handoff');}finally{console.warn=warn;}});
root?.unmount();router?.dispose();parent.postMessage({type:'calendar-fixture-results',results},location.origin);
