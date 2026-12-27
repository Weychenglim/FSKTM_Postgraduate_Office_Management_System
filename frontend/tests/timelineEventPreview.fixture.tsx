import React from 'react';
import {createRoot} from 'react-dom/client';
import {TimelineCalendar} from '../src/components/TimelineCalendar';
import type {SemesterTimelineEntry} from '../src/types';
const container=document.getElementById('root')!;
const entry:SemesterTimelineEntry={id:1,level:'P1',step:1,title:'Supervisor appointment request',detail:'Students submit appointment of supervisor forms.',action:'Student / Supervisor',deadlineStart:'2026-11-01',deadlineEnd:'2026-11-03',weekLabel:'',targetRoles:['STUDENT','LECTURER'],status:'Upcoming',displayOrder:1,operationalPeriodId:1,linkedPeriodStatus:{lifecycleStatus:'PUBLISHED',scheduleStatus:'UPCOMING',datesEnforced:true}};
const lateEntry:SemesterTimelineEntry={...entry,id:2,step:2,displayOrder:2,title:'Marks entry',deadlineStart:'2027-02-28',deadlineEnd:'2027-02-28',operationalPeriodId:null};
const longEntry:SemesterTimelineEntry={...lateEntry,id:3,step:3,displayOrder:3,title:'Module assessment and submission of final evaluation marks for the research project with supporting academic feedback'};
const middleEntry:SemesterTimelineEntry={...lateEntry,id:4,step:4,displayOrder:4,deadlineStart:'2026-12-31',deadlineEnd:'2026-12-31'};
const rangeEntry:SemesterTimelineEntry={...entry,id:5,step:5,displayOrder:5,title:'Proposal preparation',deadlineStart:'2026-12-01',deadlineEnd:'2027-01-15'};
const root=createRoot(container);
const wait=async(fn:()=>unknown)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('Timed out');};
const results:{name:string;error:string|null}[]=[];
try{
 root.render(<TimelineCalendar groups={[{level:'P1',entries:[entry,lateEntry,longEntry,middleEntry,rangeEntry]}]}/>);
 await wait(()=>[...container.querySelectorAll('button')].some(b=>b.textContent?.includes(lateEntry.title)));
 const [marksButton,middleButton]=[...container.querySelectorAll('button')].filter(b=>b.textContent?.trim()===lateEntry.title);
 if(container.clientWidth<674){
   for(const event of [marksButton,middleButton]){
     const rect=event.getBoundingClientRect();
     if(rect.left<0||rect.right>innerWidth||rect.width<200)throw Error('Compact calendar hides a milestone');
   }
   if(!marksButton.parentElement!.innerText.includes('28 February 2027'))throw Error('Missing compact milestone date');
 }else{
   const marksCard=marksButton.getBoundingClientRect();
   const marksTrack=marksButton.parentElement!.getBoundingClientRect();
   if(marksCard.width<44||marksCard.width>=140||Math.abs(marksCard.right-marksTrack.right)>2)throw Error('End-of-month Marks entry card must fit its title against the right edge');
   const middleCard=middleButton.getBoundingClientRect();
   const middleTrack=middleButton.parentElement!.getBoundingClientRect();
   if(Math.abs(middleCard.width-marksCard.width)>1||Math.abs(middleCard.left-(middleTrack.left+middleTrack.width/2))>2)throw Error('One-day card should fit its title and start at its date');
   const rangeButton=[...container.querySelectorAll('button')].find(b=>b.textContent?.trim()===rangeEntry.title)!;
   const rangeCard=rangeButton.getBoundingClientRect();
   const rangeTrack=rangeButton.parentElement!.getBoundingClientRect();
   if(Math.abs(rangeCard.width-(rangeTrack.width-2)*46/120)>2)throw Error('Multi-day card must span its full date range');
   if(marksButton.nextElementSibling)throw Error('Timeline card has an extra date marker');
   const firstButton=[...container.querySelectorAll('button')].find(b=>b.textContent?.trim()===entry.title)!;
   if(Math.abs(firstButton.getBoundingClientRect().left-firstButton.parentElement!.getBoundingClientRect().left)>2)throw Error('Event with room to fit moved away from its start date');
   const longButton=[...container.querySelectorAll('button')].find(b=>b.textContent?.trim()===longEntry.title)!;
   const longCard=longButton.getBoundingClientRect();
   const longTitle=longButton.querySelector('span')!.getBoundingClientRect();
   if(longTitle.bottom>longCard.bottom||longCard.bottom>longButton.parentElement!.getBoundingClientRect().bottom)throw Error('Wrapped timeline title is clipped');
 }
 [...container.querySelectorAll('button')].find(b=>b.textContent?.includes(entry.title))!.click();
 await wait(()=>document.querySelector('dialog[open]'));
 let modal=document.querySelector<HTMLDialogElement>('dialog[open]')!;
 if(!modal.textContent?.includes('Submissions not open yet')||modal.textContent?.includes('Dates enforced')||modal.textContent?.includes('PUBLISHED'))throw Error('Administrative status leaked');
 const labels=[...modal.querySelectorAll('dt')].map(n=>n.textContent);
 if(labels.join('|')!=='Starts on|Ends on|Project phase|Responsible parties')throw Error('Wrong detail order');
 if(modal.scrollWidth>modal.clientWidth+1)throw Error('Modal content overflows');
 modal.querySelector<HTMLButtonElement>('[aria-label="Close timeline details"]')!.click();await wait(()=>!document.querySelector('dialog[open]'));
 root.render(<TimelineCalendar groups={[{level:'P1',entries:[{...entry,linkedPeriodStatus:{...entry.linkedPeriodStatus!,datesEnforced:false}}]}]}/>);
 await new Promise(r=>setTimeout(r,10));
 [...container.querySelectorAll('button')].find(b=>b.textContent?.includes(entry.title))!.click();await wait(()=>document.querySelector('dialog[open]'));
 modal=document.querySelector('dialog[open]')!;
 if(/Submissions|unrestricted|enforced|PUBLISHED|Upcoming/.test(modal.textContent||''))throw Error('Unrestricted event shows a status message');
 if(modal.querySelectorAll('time').length!==2)throw Error('Event dates missing');
 results.push({name:'Readable late events, plain status, detail order and responsive layout',error:null});
}catch(error){results.push({name:'Timeline event preview',error:String(error)});}
parent.postMessage({type:'periods-workspace-results',results},location.origin);
