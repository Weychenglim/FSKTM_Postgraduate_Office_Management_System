import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {createMemoryRouter,RouterProvider,useLocation,type RouterProviderProps} from 'react-router';
import {SupervisorAppointmentApplicationPage} from '../src/components/SupervisorAppointmentApplicationPage';
import {StudentSupervisorAppointment} from '../src/components/StudentSupervisorAppointment';
import {SupervisorRequestDetail} from '../src/components/SupervisorRequestDetail';
import {DecisionFeedbackProvider} from '../src/components/DecisionFeedback';
import type {SupervisorResearchIntent} from '../src/types/supervisorResearchIntent';

// Real components with isolated HTTP responses: no live academic API is called.
const fields=['introduction','aim','researchQuestions','researchObjectives','significance','methodology','expectedOutcomes','skillsNeeded','timeline'] as const;
const intent=Object.fromEntries([['version',1],...fields.map(field=>[field,`Synthetic ${field}: a clear plan for investigating secure student portals.`])]) as unknown as SupervisorResearchIntent;
const saved={version:1,step:2,researchTitle:'Synthetic portal security research',projectCodeEntries:['WQE7006'],researchArea:'Cyber Security',researchAbstract:'A short overview of the synthetic portal security study.',titleOrigin:'SUPERVISOR',courseResults:[],noCoursesTaken:true,proposedSupervisorId:'SV1',researchIntent:intent};
const particulars={name:'Synthetic Student',studentId:'TEST-INTENT-001',programme:'Synthetic Computing',semester:'S1 2026/2027',identityNumber:'',identityType:'',email:'student@example.test',phone:'',address:''};
let root:Root|null=null;
let router:RouterProviderProps['router']|null=null;
let draft:typeof saved|null=null;
let requiredProposal=false;
let noDocuments=false;
let writes:{method:string;body:unknown}[]=[];
let failSave=false,failSubmit=false,holdSave=false,holdRead=false,failRead=false,unavailable=false,holdPrefill=false,failPrefill=false,intakeClosed=false;
let releaseSave:(()=>void)|null=null,releaseRead:(()=>void)|null=null,releasePrefill:(()=>void)|null=null;
let submissions=0;
const results:{name:string;error?:string}[]=[];
const container=document.getElementById('root')!;
const text=()=>container.textContent||'';
const activeId=(id:string)=>{const node=document.getElementById(id);return node&&!node.closest('[hidden]')?node:null;};
const activeSubmit=()=>[...container.querySelectorAll('button[type="submit"]')].find(node=>!node.closest('[hidden]'));
const check=(condition:unknown,message:string)=>{if(!condition)throw new Error(message);};
const until=async(predicate:()=>unknown)=>{for(let i=0;i<400;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}throw new Error(`Timed out: ${text().slice(-700)}`);};
const buttons=()=>[...document.querySelectorAll<HTMLButtonElement>('button')].filter(node=>!node.closest('[hidden]')&&!node.closest('details:not([open])'));
const button=(label:string)=>{const matches=buttons().filter(node=>node.textContent?.trim()===label);return matches.find(node=>node.closest('dialog[open],[role="dialog"]'))??matches[0];};
const click=async(label:string)=>{if(['Resume saved draft','Discard saved draft'].includes(label)&&!button(label)){const details=container.querySelector<HTMLDetailsElement>('[aria-label="Application draft"] details');if(details)details.open=true;}const node=button(label);check(node,`Missing button ${label}`);node!.click();await new Promise(resolve=>setTimeout(resolve,25));};
const input=async(id:string,value:string)=>{const node=document.getElementById(id) as HTMLInputElement|HTMLTextAreaElement;check(node,`Missing field ${id}`);Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,15));};
const response=(body:unknown,status=200)=>Response.json(body,{status});
window.fetch=async(url,options)=>{
 const path=String(url),method=options?.method??'GET';
 if(path.endsWith('/supervisor/application-draft/')){
  if(method==='GET'){const snapshot=structuredClone(draft);if(holdRead)await new Promise<void>(resolve=>{releaseRead=resolve;});if(failRead)return response({detail:'Synthetic draft load failed.'},503);return response({draft:snapshot,updatedAt:snapshot?'2026-10-21T04:00:00Z':null});}
  if(method==='PUT'){writes.push({method,body:JSON.parse(String(options!.body))});if(holdSave)await new Promise<void>(resolve=>{releaseSave=resolve;});if(failSave)return response({detail:'Synthetic draft save failed.'},503);draft=JSON.parse(String(options!.body));return response({draft,updatedAt:'2026-10-21T04:01:00Z'});}
  if(method==='DELETE'){writes.push({method,body:null});draft=null;return new Response(null,{status:204});}
 }
 if(path.endsWith('/supervisor/application-prefill/')){if(holdPrefill)await new Promise<void>(resolve=>{releasePrefill=resolve;});if(failPrefill)return response({detail:'Synthetic particulars load failed.'},503);return response({studentParticulars:particulars,proposalRequirementCode:'research-proposal',declarationText:'I declare that this application is true and accurate.'});}
 if(path.endsWith('/supervisor/candidates/'))return response([{id:'SV1',name:'Dr Synthetic Supervisor',domain:'Cyber Security',initials:'SS',filled:unavailable?5:1,total:5,selectable:!unavailable}]);
 if(path.endsWith('/supervisor/document-requirements/setup/'))return response({noDocumentsRequired:noDocuments,configured:true});
 if(path.endsWith('/supervisor/document-requirements/active/'))return response(noDocuments?[]:[{id:1,code:'research-proposal',label:'Research proposal',description:'A separate research proposal document.',isRequired:requiredProposal,isActive:true,displayOrder:1}]);
 if(path.includes('/operational-periods/availability/'))return response({enforcementEnabled:intakeClosed,canSubmit:!intakeClosed,status:intakeClosed?'CLOSED':'UNRESTRICTED',opensAt:null,closesAt:null,effectiveDueAt:null,message:''});
 if(path.endsWith('/supervisor/applications/')&&method==='GET')return response([]);
 if(path.endsWith('/supervisor/applications/')&&method==='POST'){
  const body=options!.body as FormData;writes.push({method,body});
  if(failSubmit)return response({researchIntent:{introduction:['Synthetic intent validation failure.']}},400);
  return response({id:42,status:'SUBMITTED_TO_SUPERVISOR',studentId:particulars.studentId,studentName:particulars.name,programme:particulars.programme,semester:particulars.semester,researchTitle:body.get('researchTitle'),researchArea:body.get('researchArea'),researchAbstract:body.get('researchAbstract'),projectCourseCodes:body.get('projectCourseCodes'),proposedSupervisor:'Dr Synthetic Supervisor',submittedAt:'2026-10-21T04:00:00Z',documents:[],workflow:[]},201);
 }
 if(path.endsWith('/42/research-intent/'))return response({researchIntent:intent});
 if(path.endsWith('/43/research-intent/'))return response({researchIntent:null});
 if(path.endsWith('/section-a/'))return response({sectionA:null});
 throw new Error(`Unexpected fixture HTTP ${method} ${path}`);
};
function StandaloneStudentHost(){const location=useLocation();return <><StudentSupervisorAppointment routeView={location.pathname==='/other'?'applications':'newApplication'} onNavigateToList={()=>void router!.navigate('/other')}/>{location.pathname==='/other'?<p>Returned to applications</p>:null}</>;}
async function mount(options:{noDocuments?:boolean;requiredProposal?:boolean;standaloneHost?:boolean;navigateOnSuccess?:boolean;saved?:boolean;draftContent?:typeof saved;deferRead?:boolean;deferPrefill?:boolean;failRead?:boolean;failPrefill?:boolean;intakeClosed?:boolean;unavailable?:boolean;detail?:number}={}){
 noDocuments=!!options.noDocuments;requiredProposal=!!options.requiredProposal;root?.unmount();router?.dispose();container.innerHTML='';draft=options.draftContent?structuredClone(options.draftContent):options.saved?structuredClone(saved):null;writes=[];failSave=false;failSubmit=false;holdSave=false;holdRead=!!options.deferRead;failRead=!!options.failRead;unavailable=!!options.unavailable;holdPrefill=!!options.deferPrefill;failPrefill=!!options.failPrefill;intakeClosed=!!options.intakeClosed;releasePrefill=null;releaseSave=null;releaseRead=null;submissions=0;
 root=createRoot(container);
 router=createMemoryRouter([{path:'/',element:options.detail?<SupervisorRequestDetail request={{applicationId:options.detail,status:'SUBMITTED_TO_SUPERVISOR',studentName:particulars.name,studentId:particulars.studentId,researchTitle:saved.researchTitle,researchArea:saved.researchArea,researchAbstract:saved.researchAbstract,proposedSupervisor:'Dr Synthetic Supervisor'}}/>:<SupervisorAppointmentApplicationPage onBack={()=>router!.navigate('/other')} onSuccess={()=>{submissions++;if(options.navigateOnSuccess)void router!.navigate('/other');}}/>},{path:'/other',element:<p>Returned to applications</p>}],{initialEntries:['/']});
 if(options.standaloneHost)router=createMemoryRouter([{path:'*',element:<StandaloneStudentHost/>}]);
 root.render(<React.StrictMode>{options.standaloneHost?<RouterProvider router={router}/>:<DecisionFeedbackProvider scopeKey="wizard-fixture"><RouterProvider router={router}/></DecisionFeedbackProvider>}</React.StrictMode>);
 await until(()=>options.detail?text().includes('Research details'):options.deferPrefill?text().includes('Supervisor Appointment Application'):options.failPrefill?text().includes('Synthetic particulars load failed.'):text().includes('Synthetic Student'));
 if(options.failRead)await until(()=>text().includes('Synthetic draft load failed.'));
 if(!options.detail&&!options.deferRead&&!options.deferPrefill&&!options.failRead)await until(()=>button('Save draft')&&!button('Save draft')!.disabled);
}
async function resume(){if(!activeId('research-title-input'))await click('Resume saved draft');await until(()=>activeId('research-title-input'));}
async function review(){await resume();await click('Continue');await until(()=>activeId('supervisor-selection'));await click('Continue');await until(()=>activeId('supervisor-declaration'));}
async function verifySubmissionFeedback(){
 const notifications=()=>[...document.querySelectorAll('[aria-label="Dismiss notification"]')];
 await until(()=>notifications().some(button=>button.closest('[role="status"]')?.querySelector('p')?.textContent==='Supervisor application submitted.'));
 check(notifications().length===1,'Submission should show exactly one confirmation');
}
async function scenario(name:string,run:()=>Promise<void>){try{await run();results.push({name});}catch(error){results.push({name,error:error instanceof Error?error.message:String(error)});}}
const preview=new URL(parent.location.href).searchParams.get('preview');
if(!preview){ await scenario('standalone student workspace retains the outcome when its application editor closes',async()=>{
  await mount({saved:true,standaloneHost:true});await review();container.querySelector<HTMLInputElement>('#supervisor-declaration')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Submit application');await until(()=>text().includes('Returned to applications'));await verifySubmissionFeedback();check(writes.filter(row=>row.method==='POST').length===1,'Standalone submission duplicated');
 }); await scenario('confirmed submission delivers one outcome after editor navigation',async()=>{
  await mount({saved:true,navigateOnSuccess:true});await review();container.querySelector<HTMLInputElement>('#supervisor-declaration')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Submit application');await until(()=>text().includes('Returned to applications'));check(!document.querySelector('#submission-supervisor-form'),'Submitted editor still mounted');await verifySubmissionFeedback();check(submissions===1&&writes.filter(row=>row.method==='POST').length===1,'Submission duplicated');check(!document.querySelector('dialog[open]'),'Completed draft caused exit warning');
 });
 await scenario('resuming restores valid earlier steps without completing unfinished answers or uploads',async()=>{
  const completed=()=>[...container.querySelectorAll('[aria-label="Application progress"] button')].map(node=>node.textContent||'');
  await mount({saved:true});await resume();check(completed().some(label=>label.includes('Your details')),'Resume lost completed Step 1');container.querySelector<HTMLButtonElement>('[aria-label="Application progress"] button')!.click();await until(()=>activeId('completed-courses-no'));check(container.querySelector<HTMLInputElement>('#completed-courses-no')!.checked,'Returning to restored Step 1 lost saved answers');
  await mount({draftContent:{...saved,step:4}});await until(()=>activeId('supervisor-selection'));check(!activeSubmit(),'Review bypassed the fresh supervisor/document check');check(completed().some(label=>label.includes('Your details'))&&completed().some(label=>label.includes('Research intent')),'Later resume lost valid earlier writing steps');check(!completed().some(label=>label.includes('Supervisor and documents')),'Resume incorrectly completed current availability and uploads');
  await mount({draftContent:{...saved,step:3,noCoursesTaken:false,researchArea:''}});await until(()=>activeId('completed-courses-no'));check(!activeId('supervisor-selection'),'Incomplete answers were bypassed');check(completed().length===0,'Incomplete saved answers were marked complete');
 });
 await scenario('progress revisits reached steps and validates edits before moving forward',async()=>{
  await mount();const toolbar=container.querySelector('[aria-label="Application draft"]')!;check(toolbar.contains(button('Save draft')!),'Save must be in the top draft toolbar');check(toolbar.parentElement?.contains(document.getElementById('application-step-title')),'Draft controls must share the step-heading row');check(!container.querySelector('#application-navigation')?.contains(button('Save draft')!),'Save remains in the footer');check(toolbar.querySelector('details summary'),'Draft explanation must be a disclosure');
  check(!container.querySelector('[aria-label="Application progress"] button'),'Unvisited steps must not be jump links');container.querySelector<HTMLInputElement>('#completed-courses-no')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('research-title-input'));const completed=container.querySelector<HTMLButtonElement>('[aria-label="Application progress"] button');check(completed,'Completed step must be reachable');completed!.click();await until(()=>activeId('completed-courses-no'));check(!activeId('research-title-input'),'Completed-step navigation failed');
  await mount({saved:true,noDocuments:true});await review();
  const progressButton=(label:string)=>[...container.querySelectorAll<HTMLButtonElement>('[aria-label="Application progress"] button')].find(node=>node.textContent?.includes(label));
  const researchStep=progressButton('Research intent')!;
  researchStep.click();await until(()=>activeId('research-title-input'));
  const supervisorStep=progressButton('Supervisor and documents');
  check(supervisorStep,'Previously reached Step 3 must be clickable from Step 2');
  if(innerWidth>=640)check(getComputedStyle(supervisorStep!).cursor==='pointer','Clickable progress step must show a pointer cursor');
  await input('research-title-input','');supervisorStep!.click();await until(()=>!!document.getElementById('research-title-input-error'));
  check(activeId('research-title-input'),'Progress navigation bypassed the Step 2 validation error');
  await input('research-title-input',saved.researchTitle);
  supervisorStep!.click();await until(()=>activeId('supervisor-selection'));
  const reviewStep=progressButton('Review and submit');
  check(reviewStep,'Previously reached review must be clickable');
  reviewStep!.click();await until(()=>activeId('supervisor-declaration'));
  check(writes.length===0,'Step navigation saved or submitted the application');
 });
 await scenario('research writing has ordered separate cards and a summary at the end',async()=>{
  await mount({saved:true});await resume();const step=container.querySelector('[data-application-step="2"]')!;const cards=[...step.children];check(cards.length===5,'Research step must have five separate cards');const overview=document.getElementById('project-details')!;const controls=[...overview.querySelectorAll('input,textarea')].map(node=>node.id);check(controls.indexOf('project-course-codes-input')<controls.indexOf('research-area-input'),'Course codes must come first');check(controls.indexOf('research-area-input')<controls.indexOf('research-title-input'),'Research area must precede title');check(!overview.querySelector('textarea[id^="research-intent-"]'),'Writing still inside project details');check(cards.at(-1)?.contains(document.getElementById('research-abstract-input')),'Abstract must follow the research plan');
 });
 await scenario('course and project errors belong below their controls and survive unrelated edits',async()=>{
  await mount();await click('Continue');const courses=document.getElementById('courses-taken')!;check(courses.querySelector('[role="alert"]'),'Course error must be inside its card');const yes=document.getElementById('completed-courses-yes') as HTMLInputElement;check(yes.getAttribute('aria-describedby'),'Course question must describe its error');container.querySelector<HTMLInputElement>('#completed-courses-no')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('research-title-input'));await click('Continue');const projectCode=document.getElementById('project-course-codes-input')!;check(projectCode.getAttribute('aria-describedby')&&document.getElementById(projectCode.getAttribute('aria-describedby')!),'Required code must block continuation with an associated error');await input('project-course-codes-input','WQD7002');await click('Continue');const area=document.getElementById('research-area-input')!;const errorId=area.getAttribute('aria-describedby');check(errorId&&document.getElementById(errorId),'Area error must be associated with input');check(!!(area.compareDocumentPosition(document.getElementById(errorId!)!)&Node.DOCUMENT_POSITION_FOLLOWING),'Error must follow input');await input('research-title-input','An unrelated change');check(document.getElementById(errorId!),'Unrelated edit cleared area error');await input('research-area-input','Cyber security');check(!document.getElementById(errorId!),'Corrected field retained stale error');
 });
 await scenario('supervisor and declaration errors follow the controls they describe',async()=>{
  await mount({saved:true});await resume();await click('Continue');await until(()=>activeId('supervisor-selection'));const summary=document.getElementById('supervisor-selection')!;const clear=[...summary.querySelectorAll<HTMLButtonElement>('button')].find(node=>/clear/i.test(node.getAttribute('aria-label')||node.textContent||''));check(clear,'Selected supervisor clear action missing');clear!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');const alert=summary.querySelector('[role="alert"]');check(alert&&!!(summary.querySelector('input')!.compareDocumentPosition(alert)&Node.DOCUMENT_POSITION_FOLLOWING),'Selection error must follow selection controls');await mount({saved:true});await review();await click('Submit application');const declaration=document.getElementById('supervisor-declaration')!;const errorId=declaration.getAttribute('aria-describedby');check(errorId&&document.getElementById(errorId),'Declaration must describe its inline error');check(!!(declaration.compareDocumentPosition(document.getElementById(errorId!)!)&Node.DOCUMENT_POSITION_FOLLOWING),'Declaration error must follow checkbox');
 });
 await scenario('individual course errors and required uploads are attached below the exact control',async()=>{
  await mount();container.querySelector<HTMLInputElement>('#completed-courses-yes')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');const course=document.getElementById('course-0-courseName')!;check(course.getAttribute('aria-describedby')==='course-0-courseName-error','Course row error has no exact destination');check(document.getElementById('course-0-courseName-error'),'Course row error is missing');await input('course-0-courseCode','WQD7001');check(document.getElementById('course-0-courseName-error'),'Unrelated course edit cleared the error');
  await mount({saved:true,requiredProposal:true});await resume();container.querySelector<HTMLInputElement>('#research-title-origin-STUDENT')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('supporting-documents'));await click('Continue');const upload=document.getElementById('supervisor-document-research-proposal') as HTMLInputElement;check(upload.getAttribute('aria-describedby')==='upload-error-research-proposal','Required upload error is not associated');check(document.getElementById('upload-error-research-proposal'),'Required upload error is missing');const transfer=new DataTransfer();transfer.items.add(new File(['bad'],'invalid.txt',{type:'text/plain'}));upload.files=transfer.files;upload.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,20));const error=document.getElementById('upload-error-research-proposal');check(error&&!!(upload.compareDocumentPosition(error)&Node.DOCUMENT_POSITION_FOLLOWING),'Invalid file error must be below upload');check(error?.textContent?.includes('PDF')||error?.textContent?.includes('DOCX'),'Invalid file did not explain accepted types');
 });
 await scenario('compact draft disclosure fits mobile and dismisses with Escape without losing writing',async()=>{
  await mount({saved:true});await resume();const toolbar=container.querySelector<HTMLElement>('[aria-label="Application draft"]')!;check(toolbar.getBoundingClientRect().height<130,'Collapsed sticky toolbar is too tall');const details=toolbar.querySelector<HTMLDetailsElement>('details')!;const summary=details.querySelector('summary')!;summary.click();await new Promise(resolve=>setTimeout(resolve,20));const panel=details.querySelector('div')!.getBoundingClientRect();check(panel.left>=0&&panel.right<=innerWidth+1,'Draft popover overflows viewport');summary.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await new Promise(resolve=>setTimeout(resolve,20));check(!details.open,'Escape did not dismiss draft details');summary.click();await new Promise(resolve=>setTimeout(resolve,20));container.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,20));check(!details.open,'Outside pointer did not dismiss draft details');check((document.getElementById('research-title-input') as HTMLInputElement).value===saved.researchTitle,'Disclosure dismissal lost writing');
 });
 await scenario('four steps expose only current inputs and no early submit',async()=>{
  await mount();check(container.querySelectorAll('[aria-current="step"]').length===1,'Exactly one current step');check(container.querySelector('[aria-label="Application progress"]'),'Missing progress indicator');check(!activeId('research-title-input'),'Future required fields exposed');check(!activeSubmit(),'Final submit exposed early');check(document.documentElement.scrollWidth<=innerWidth+1,'Details overflow');
 });
 await scenario('Continue blocks incomplete course declaration then advances without hidden validation',async()=>{
  await mount();await click('Continue');check(!activeId('research-title-input'),'Incomplete courses advanced');const none=container.querySelector<HTMLInputElement>('input[name="completed-courses"][value="no"]');check(none,'Explicit no-courses answer missing');none!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('research-title-input'));check(container.querySelectorAll('textarea[id^="research-intent-"]').length===9,'Nine intent fields required');await click('Continue');check(!!activeId('research-title-input'),'Blank intent advanced');check(document.documentElement.scrollWidth<=innerWidth+1,'Research fields overflow');
 });
 await scenario('incomplete draft saves text only and resumes automatically after remount',async()=>{
  await mount();container.querySelector<HTMLInputElement>('input[name="completed-courses"][value="no"]')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('research-title-input'));await input('research-title-input','Saved working title');await input('research-intent-introduction','An unfinished saved introduction');await click('Save draft');await until(()=>writes.length===1);await until(()=>button('Save draft')&&!button('Save draft')!.disabled);const body=writes[0].body as Record<string,unknown>;check(body.version===1&&body.step===2,'Incorrect saved step');check(!('declarationAccepted'in body)&&!('studentParticulars'in body)&&!('documents'in body),'Draft contains identity/declaration/files');check(body.researchIntent,'Draft omits research intent');check(submissions===0,'Saving submitted an application');
  const toast=document.querySelector('[role="status"][aria-atomic="true"]');check(toast?.textContent?.includes('Draft saved.'),'Successful save must show the portal toast');check(!text().includes('Draft saved.'),'Save confirmation must not add a form paragraph');document.querySelector<HTMLButtonElement>('[aria-label="Dismiss notification"]')!.click();await until(()=>!document.querySelector('[role="status"][aria-atomic="true"]'));
  const persisted=structuredClone(draft!);await mount({draftContent:persisted});check(activeId('research-title-input'),'Existing draft did not resume automatically');const metadata=container.querySelector('details time');check(metadata?.getAttribute('datetime')&&metadata.closest('div')?.textContent?.includes('Last saved'),'Saved timestamp must be labelled semantic metadata');await resume();check((document.getElementById('research-title-input') as HTMLInputElement).value==='Saved working title','Resume lost title');check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value==='An unfinished saved introduction','Resume lost partial writing');check(/files|documents/i.test(text())&&/again|reselect|choose/i.test(text()),'Resumed files guidance missing');check(!container.querySelector<HTMLInputElement>('#supervisor-declaration:checked'),'Declaration restored');
 });
 await scenario('failed save retains entered writing and shows actionable feedback',async()=>{
  await mount({saved:true});await resume();await input('research-intent-introduction','Keep my unsaved introduction');failSave=true;await click('Save draft');await until(()=>text().includes('Synthetic draft save failed.'));check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value==='Keep my unsaved introduction','Failure lost text');check(submissions===0,'Failed save submitted');
 });
 await scenario('pending save prevents duplicate save and competing submission',async()=>{
  await mount({saved:true});await resume();holdSave=true;await click('Save draft');await until(()=>releaseSave);check(button('Save draft')?.disabled||buttons().some(node=>/Saving/.test(node.textContent||'')&&node.disabled),'Save not guarded');check(!activeSubmit(),'Submit appeared while saving');releaseSave!();await until(()=>button('Save draft')&&!button('Save draft')!.disabled);check(writes.length===1,'Duplicate mutation');
 });
 await scenario('initial draft loading prevents editing before automatic restoration',async()=>{
  await mount({saved:true,deferRead:true});check(button('Save draft')?.disabled,'Saving allowed before initial draft read');const fieldset=container.querySelector('form > fieldset') as HTMLFieldSetElement;check(fieldset?.disabled,'Form accepts edits before saved work is loaded');await click('Continue');check(!activeId('research-title-input'),'Continue bypassed draft loading');await until(()=>releaseRead);holdRead=false;releaseRead!();await until(()=>activeId('research-title-input'));check((document.getElementById('research-title-input') as HTMLInputElement).value===saved.researchTitle,'Delayed draft did not restore');check(writes.length===0,'Automatic resume wrote to the server');
 });
 await scenario('restoration waits for student particulars before deciding the resume step',async()=>{
  await mount({draftContent:{...saved,step:3},deferPrefill:true});await until(()=>releasePrefill);check(container.querySelector('form > fieldset')?.hasAttribute('disabled'),'Editing enabled before restoring with current particulars');holdPrefill=false;releasePrefill!();await until(()=>button('Save draft')&&!button('Save draft')!.disabled);check(activeId('supervisor-selection'),'Slow particulars incorrectly forced an earlier step');const completed=[...container.querySelectorAll('[aria-label="Application progress"] button')].map(node=>node.textContent||'');check(completed.some(label=>label.includes('Your details'))&&completed.some(label=>label.includes('Research intent')),'Slow particulars lost valid saved completion');check(writes.length===0,'Restoration saved or submitted automatically');
 });
 await scenario('automatic resume is clean and does not submit or prompt on leaving',async()=>{
  await mount({saved:true});check(activeId('research-title-input'),'Saved work hidden until manual Resume');check(text().includes('Draft restored.'),'Automatic restoration was not announced');const notice=[...container.querySelectorAll<HTMLElement>('[role="status"]')].find(node=>node.textContent?.startsWith('Draft restored.'));check(notice?.classList.contains('sr-only'),'Restoration must be announced without a separate visible row');const details=container.querySelector<HTMLDetailsElement>('[aria-label="Application draft"] details')!;check(!details.open&&details.textContent?.includes('Files must be reattached before submitting.'),'Restoration reminder must be available in Draft details');details.querySelector('summary')!.click();await new Promise(resolve=>setTimeout(resolve,20));check(details.open,'Draft reminder disclosure did not open');details.querySelector('summary')!.click();check(!text().includes('Unsaved changes'),'Restored saved work marked dirty');check(writes.length===0&&submissions===0,'Automatic restore mutated records');await click('Back to Applications');await until(()=>text().includes('Returned to applications'));check(!document.querySelector('dialog[open],[role="dialog"]'),'Clean restored draft blocked navigation');
 });
 await scenario('incomplete earlier research is opened before later saved progress',async()=>{
  await mount({draftContent:{...saved,step:4,researchArea:''}});check(activeId('research-title-input'),'Invalid research step was skipped');check(!activeId('supervisor-selection')&&!activeSubmit(),'Later saved step bypassed unfinished research');check((document.getElementById('research-title-input') as HTMLInputElement).value===saved.researchTitle,'Fallback lost saved writing');
 });
 await scenario('unavailable saved supervisor requires a fresh choice before review',async()=>{
  await mount({draftContent:{...saved,step:4},unavailable:true});check(activeId('supervisor-selection'),'Saved review did not reopen supervisor step');await click('Continue');check(text().includes('Choose a currently available research supervisor.'),'Unavailable supervisor was not rechecked');check(!activeSubmit()&&writes.length===0,'Unavailable saved choice advanced or submitted');
 });
 await scenario('retry after failed initial load preserves new edits and requires explicit restore',async()=>{
  await mount({saved:true,failRead:true});container.querySelector<HTMLInputElement>('#completed-courses-no')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Continue');await until(()=>activeId('research-title-input'));await input('research-title-input','Writing after failed load');failRead=false;await click('Retry');await until(()=>button('Save draft')&&!button('Save draft')!.disabled);check((document.getElementById('research-title-input') as HTMLInputElement).value==='Writing after failed load','Retry overwrote new writing');await click('Resume saved draft');await until(()=>document.querySelector('dialog[open],[role="dialog"]'));await click('Keep editing');check((document.getElementById('research-title-input') as HTMLInputElement).value==='Writing after failed load','Cancelled retry restore lost edits');check(writes.length===0,'Retry wrote to the server');
 });
 await scenario('failed particulars recover without overwriting restored text or subsequent course edits',async()=>{
  await mount({draftContent:{...saved,step:3},failPrefill:true});check(activeId('completed-courses-no'),'Failed particulars must reopen details for recovery');check((document.getElementById('research-title-input') as HTMLInputElement).value===saved.researchTitle,'Failed particulars lost restored research');container.querySelector<HTMLInputElement>('#completed-courses-yes')!.click();await new Promise(resolve=>setTimeout(resolve,20));await input('course-0-courseName','New course after failed particulars');failPrefill=false;await click('Retry');await until(()=>text().includes('Synthetic Student'));check((document.getElementById('course-0-courseName') as HTMLInputElement).value==='New course after failed particulars','Particulars retry overwrote course edits');check(activeId('completed-courses-yes'),'Particulars retry skipped unfinished details');check(writes.length===0,'Recovery saved or submitted automatically');
 });
 await scenario('empty saved course-code arrays require completion and restore cleanly',async()=>{
  await mount({draftContent:{...saved,step:3,projectCodeEntries:[]}});check(activeId('project-course-codes-input'),'Missing required code must return to research details');check((document.getElementById('project-course-codes-input') as HTMLInputElement).required,'Code must be marked required');check(!text().includes('Add course code'),'Single code should have no Add control');check((document.getElementById('project-course-codes-input') as HTMLInputElement).value==='','Empty course codes gained content');check(!text().includes('Unsaved changes'),'Normalizing an empty course-code array marked restored writing dirty');await click('Back to Applications');await until(()=>text().includes('Returned to applications'));check(!document.querySelector('dialog[open],[role="dialog"]'),'Empty-array normalization blocked clean navigation');
 });
 await scenario('an old initial read cannot overwrite a newly opened application form',async()=>{
  await mount({saved:true,deferRead:true});await until(()=>releaseRead);const releaseOld=releaseRead!;await mount({draftContent:{...saved,researchTitle:'Newer session work'}});releaseOld();await new Promise(resolve=>setTimeout(resolve,40));check((document.getElementById('research-title-input') as HTMLInputElement).value==='Newer session work','Unmounted response overwrote the newly opened draft');check(writes.length===0,'Stale read caused a write');
 });
 await scenario('both title origins respect optional documents without a proposal warning',async()=>{
  for(const origin of ['STUDENT','SUPERVISOR'] as const){await mount({draftContent:{...saved,titleOrigin:origin,step:2}});await resume();check(!text().includes('proposal requirement is not configured'),'Title origin raised setup warning');await click('Continue');await until(()=>activeId('supervisor-selection'));await click('Continue');await until(()=>activeId('supervisor-declaration'));check(!document.getElementById('upload-error-research-proposal'),'Optional upload became required');}
 });
 await scenario('explicit no documents setup allows review and submission without uploads',async()=>{
  await mount({saved:true,noDocuments:true});await resume();await click('Continue');await until(()=>activeId('supervisor-selection'));check(text().includes('No supporting documents required.'),'Missing no-documents guidance');check(!document.getElementById('supervisor-document-research-proposal'),'Upload still displayed');await click('Continue');await until(()=>activeId('supervisor-declaration'));(document.getElementById('supervisor-declaration') as HTMLInputElement).click();await new Promise(resolve=>setTimeout(resolve,20));await click('Submit application');await until(()=>submissions===1);const body=writes.find(row=>row.method==='POST')!.body as FormData;check(body.getAll('documents').length===0,'Unexpected uploads');
 });
 await scenario('reopening a reviewed draft requires fresh required files and declaration',async()=>{
  await mount({requiredProposal:true,draftContent:{...saved,step:3,titleOrigin:'STUDENT'}});const upload=document.getElementById('supervisor-document-research-proposal') as HTMLInputElement;const transfer=new DataTransfer();transfer.items.add(new File(['%PDF-1.4 synthetic'],'saved-proposal.pdf',{type:'application/pdf'}));upload.files=transfer.files;upload.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,25));await click('Continue');await until(()=>activeId('supervisor-declaration'));container.querySelector<HTMLInputElement>('#supervisor-declaration')!.click();await new Promise(resolve=>setTimeout(resolve,20));await click('Save draft');await until(()=>writes.length===1&&button('Save draft')&&!button('Save draft')!.disabled);check(draft?.step===4,'Reviewed draft did not save its step');const payload=writes[0].body as Record<string,unknown>;check(!('documents'in payload)&&!('declarationAccepted'in payload),'Saved draft contains files or declaration');const persisted=structuredClone(draft!);await mount({requiredProposal:true,draftContent:persisted});check(activeId('supervisor-selection'),'Reviewed draft did not return to fresh checks');check(!container.querySelector<HTMLInputElement>('#supervisor-declaration')!.checked,'Declaration was restored');check(!text().includes('saved-proposal.pdf'),'Previous file was silently restored');await click('Continue');check(document.getElementById('upload-error-research-proposal'),'Missing required file did not block review');check(!activeSubmit()&&writes.length===0,'Missing file advanced or submitted');
 });
 await scenario('closed intake permits draft continuation but still blocks submission',async()=>{
  await mount({saved:true,intakeClosed:true});await review();check(button('Submit application')?.disabled,'Restoring a draft bypassed closed intake');container.querySelector<HTMLInputElement>('#supervisor-declaration')!.click();await new Promise(resolve=>setTimeout(resolve,20));container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,30));check(writes.length===0&&submissions===0,'Closed intake allowed submission');await click('Save draft');await until(()=>writes.some(row=>row.method==='PUT')&&button('Save draft')&&!button('Save draft')!.disabled);check(!writes.some(row=>row.method==='POST'),'Saving in closed intake submitted an application');
 });
 await scenario('resuming over unsaved writing requires confirmation and cancellation preserves it',async()=>{
  await mount({saved:true});await resume();await input('research-intent-introduction','Keep these current edits');await click('Resume saved draft');await until(()=>document.querySelector('dialog[open],[role="dialog"]'));await click('Keep editing');check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value==='Keep these current edits','Cancelling resume lost edits');await click('Resume saved draft');await until(()=>document.querySelector('dialog[open],[role="dialog"]'));await click('Resume saved draft');await until(()=>!document.querySelector('dialog[open],[role="dialog"]'));check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value===intent.introduction,'Confirmed resume did not restore saved text');check(writes.length===0,'Resume made an academic or draft write');
 });
 await scenario('discarding saved draft requires confirmation and preserves current writing',async()=>{
  await mount({saved:true});await resume();await input('research-intent-introduction','Current writing survives server-draft deletion');await click('Discard saved draft');await until(()=>document.querySelector('dialog[open],[role="dialog"]'));await click('Keep editing');check(writes.length===0&&draft!==null,'Cancellation deleted the draft');await click('Discard saved draft');await until(()=>document.querySelector('dialog[open],[role="dialog"]'));await click('Discard saved draft');await until(()=>writes.some(row=>row.method==='DELETE')&&!document.querySelector('dialog[open],[role="dialog"]'));check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value==='Current writing survives server-draft deletion','Discarding saved draft lost current writing');check(draft===null,'Server draft was not deleted');check(!button('Resume saved draft'),'Deleted draft can still be resumed');
 });
 await scenario('continuing from the bottom of Step 3 brings the review heading into view and focuses it',async()=>{
  await mount({saved:true});await resume();await click('Continue');await until(()=>activeId('supervisor-selection'));
  const heading=document.getElementById('application-step-title')!;heading.focus({preventScroll:true});
  document.getElementById('application-navigation')!.scrollIntoView({block:'end',behavior:'instant'});
  // Commit the discrete click before its browser default action, as with a real pointer click.
  const commitClick=()=>flushSync(()=>{});document.addEventListener('click',commitClick);
  try{await click('Continue');}finally{document.removeEventListener('click',commitClick);}
  await until(()=>activeId('supervisor-declaration'));
  await new Promise(resolve=>setTimeout(resolve,100));
  check(!document.getElementById('supervisor-declaration')!.getAttribute('aria-describedby'),'Continue unexpectedly validated the declaration');
  check(submissions===0,'Continue submitted the application');
  const {top, bottom}=heading.getBoundingClientRect();
  const scroller=document.scrollingElement!;
  const atScrollLimit=scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop<=2;
  check(top>=-1&&bottom<=innerHeight&&(top<100||atScrollLimit),`Review heading was not brought into view: ${top}`);
  check(document.activeElement===heading,'Review heading did not receive keyboard focus');
 });
 await scenario('review shows student details and abstract inline, groups intent and retains edit and Back navigation',async()=>{
  await mount({saved:true});await review();
  const declaration = activeId('supervisor-declaration') as HTMLInputElement;
  const declarationText = document.getElementById('supervisor-declaration-text')!;
  const checkbox = declaration.getBoundingClientRect();
  const firstLineCenter = declarationText.getBoundingClientRect().top + parseFloat(getComputedStyle(declarationText).lineHeight) / 2;
  check(Math.abs(checkbox.top + checkbox.height / 2 - firstLineCenter) < 0.5, 'Declaration checkbox is off-center from the first line');
  const currentStep = declaration.closest('[data-application-step]')!;
  const headings = [...currentStep.querySelectorAll('h3')].map(heading => heading.textContent);
  check(headings.join('|') === 'Student details and courses|Research|Supervisor and documents|Declaration', 'Review does not follow the form order');
  const research = () => currentStep.querySelector('section[aria-labelledby="review-research-title"]')!;
  const panels = () => [...research().querySelectorAll<HTMLDetailsElement>('details')];
  const student = currentStep.querySelector('section[aria-labelledby="review-student-title"]')!;
  check(student.querySelector('[data-student-particulars]')?.getClientRects().length && !student.querySelector('details'),'Student particulars are hidden');
  const abstract = [...research().querySelectorAll('dd')].find(answer=>answer.textContent===saved.researchAbstract)!;
  check(abstract?.getClientRects().length&&!abstract.closest('details'),'Research abstract is hidden');
  check(panels().map(panel=>panel.querySelector('summary')?.textContent).join('|')==='Background and purpose|Questions and objectives|Research plan','Review lost the profile group structure');
  check(panels().every(panel=>!panel.open&&!panel.parentElement?.closest('details')), 'Intent panels start open or are nested');
  for(const panel of panels()) panel.querySelector('summary')!.click();
  check(panels().every(panel=>panel.open),'Intent panels do not open independently');
  for (const field of fields) check(panels().some(panel=>panel.textContent?.includes(String(intent[field as keyof typeof intent]))), `Review missing ${field}`);
  for (const field of [student.querySelector('dt')!, abstract.previousElementSibling!, panels()[0].querySelector('dt')!, currentStep.querySelector('[aria-labelledby="review-supervisor-title"] dt')!]) {
    const fieldStyle = getComputedStyle(field), answerStyle = getComputedStyle(field.nextElementSibling!);
    check(parseFloat(answerStyle.fontSize) > parseFloat(fieldStyle.fontSize) && Number(fieldStyle.fontWeight) > Number(answerStyle.fontWeight), 'Review field labels and answers have the same typography');
  }
  declaration.click();await new Promise(resolve=>setTimeout(resolve,20));
  currentStep.querySelector<HTMLAnchorElement>('a[href="#project-details"]')!.click();await until(()=>activeId('research-intent-aim'));
  await input('research-intent-aim','A revised synthetic aim');await click('Continue');await click('Continue');
  await until(()=>activeId('supervisor-declaration'));
  check(!(document.getElementById('supervisor-declaration') as HTMLInputElement).checked,'Editing retained declaration');
  check(panels().every(panel=>!panel.open), 'Returning to review left the answers expanded');
  check(document.documentElement.scrollWidth<=innerWidth+1,'Review overflows');
  check(document.getElementById('application-navigation')?.contains(button('Back')!),'Back moved away from the current navigation');
  await click('Back');await until(()=>activeId('supporting-documents'));
 });
 await scenario('final submission sends one structured intent with shared fields once',async()=>{
  await mount({saved:true});await review();(document.getElementById('supervisor-declaration') as HTMLInputElement).click();await new Promise(resolve=>setTimeout(resolve,20));await click('Submit application');await until(()=>submissions===1);const final=writes.find(row=>row.method==='POST')!.body as FormData;const sent=JSON.parse(String(final.get('researchIntent')));for(const field of fields)check(sent[field]===intent[field as keyof typeof intent],`Submission lost ${field}`);check(final.getAll('researchTitle').length===1&&final.get('proposedSupervisorId')==='SV1','Duplicate/missing shared fields');check(writes.filter(row=>row.method==='POST').length===1,'Repeated submission');
 });
 await scenario('server validation error returns to research step and retains the draft',async()=>{
  await mount({saved:true});await review();failSubmit=true;(document.getElementById('supervisor-declaration') as HTMLInputElement).click();await new Promise(resolve=>setTimeout(resolve,20));await click('Submit application');await until(()=>text().includes('Synthetic intent validation failure.'));await until(()=>activeId('research-intent-introduction'));check((document.getElementById('research-intent-introduction') as HTMLTextAreaElement).value===intent.introduction,'Server error lost intent');check(submissions===0&&draft!==null,'Failed submit cleared saved draft');
 });
 await scenario('authorised detail reads full intent and legacy record is explicit',async()=>{
  await mount({detail:42});await until(()=>text().includes(intent.introduction));
  const groups=[...container.querySelectorAll<HTMLDetailsElement>('[aria-label="Submitted Research Intent"] details')];
  check(groups.length===3&&groups[0].open&&!groups[1].open&&!groups[2].open,'Unexpected intent groups or default expansion');
  const groupHeader=getComputedStyle(groups[0].querySelector('summary')!);
  const fieldLabel=getComputedStyle(groups[0].querySelector('dt')!);
  check(parseFloat(getComputedStyle(groups[0]).borderLeftWidth)>0,'Intent panel has no visible border');
  check(groupHeader.backgroundColor!=='rgba(0, 0, 0, 0)','Open group header has no tint');
  check(parseFloat(fieldLabel.fontSize)<parseFloat(groupHeader.fontSize)&&fieldLabel.fontWeight==='600','Field label does not sit below the group header in the type hierarchy');
  const fieldRows=[...groups[0].querySelector('dl')!.children];
  check(parseFloat(getComputedStyle(fieldRows[0]).borderBottomWidth)>0||parseFloat(getComputedStyle(fieldRows[1]).borderTopWidth)>0,'No visible divider between answers');
  for(const field of fields)check(text().includes(String(intent[field as keyof typeof intent])),`Detail missing ${field}`);
  check(document.documentElement.scrollWidth<=innerWidth+1,'Submitted detail overflows');
  await mount({detail:43});await until(()=>/not recorded/i.test(text())&&/Research Intent|Research intent/.test(text()));check(!text().includes(intent.introduction),'Legacy displays fabricated intent');
 });
 root?.unmount();router?.dispose();
}else{
 if(preview==='detail')await mount({detail:42});else{await mount({saved:true});if(preview==='draft')container.querySelector<HTMLDetailsElement>('[aria-label="Application draft"] details')!.open=true;else if(preview==='saved')await click('Save draft');else if(preview==='review')await review();else{await resume();if(preview==='intent-fields'){await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));activeId('research-intent-fields')!.scrollIntoView({block:'start'});}}}
}
parent.postMessage({type:'research-intent-results',results},location.origin);
