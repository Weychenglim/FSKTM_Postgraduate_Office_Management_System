import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AlertMessage} from '../src/components/AlertMessage';
import {DecisionFeedbackProvider, useDecisionFeedback} from '../src/components/DecisionFeedback';
import {PortalModal} from '../src/components/PortalModal';
import {request} from '../src/services/apiClient';

const results: {name: string; error?: string}[] = [];
const check = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const wait = (ms = 250) => new Promise(resolve => setTimeout(resolve, ms));
let answer: () => Promise<Response>;
window.fetch = () => answer();
const refuse = async () => new Response(JSON.stringify({detail: 'The change was refused.'}), {status: 500, headers: {'Content-Type': 'application/json'}});

function Page() {
  const notify = useDecisionFeedback()!;
  const [top, setTop] = useState('');
  const [bottom, setBottom] = useState('');
  const [inside, setInside] = useState('');
  const [modal, setModal] = useState(false);
  const send = async (show: (message: string) => void, method?: string) => {
    show('');
    try { await request('/test/', method ? {method} : undefined); } catch (error) { show((error as Error).message); }
  };
  return <>
    <header className="sticky top-0 z-10 h-16 border-b bg-white">Top bar</header>
    {top && <AlertMessage type="error" title="Draft wasn’t deleted" message={top}/>}
    <button id="open-modal" onClick={() => setModal(true)}>Open</button>
    <div style={{height: 1600}}>Form</div>
    {bottom && <AlertMessage type="error" title="Period wasn’t changed" message={bottom}/>}
    <div className="flex gap-3 pt-6">
      <button id="delete" className="h-11" onClick={() => void send(setTop, 'DELETE')}>Delete</button>
      <button id="publish" className="h-11" onClick={() => void send(setBottom, 'POST')}>Publish</button>
      <button id="load" className="h-11" onClick={() => void send(setTop)}>Load</button>
      <button id="toast" className="h-11" onClick={() => void send(message => message && notify(message, 'danger'), 'PATCH')}>Save</button>
    </div>
    <div style={{height: 900}}>History</div>
    <PortalModal isOpen={modal} onClose={() => setModal(false)}>
      {inside && <AlertMessage type="error" message={inside}/>}
      <div style={{height: 1500}}>Long dialog</div>
      <button id="inside" onClick={() => void send(setInside, 'PUT')}>Save in dialog</button>
    </PortalModal>
  </>;
}

const root = document.getElementById('root')!;
const press = async (id: string) => {
  const button = document.getElementById(id)!;
  button.scrollIntoView({block: 'nearest'});
  await wait(50);
  const from = button.getBoundingClientRect().top;
  button.click();
  await wait();
  return Math.abs(button.getBoundingClientRect().top - from);
};
const alert = () => document.querySelector<HTMLElement>('[role="alert"]');
const inView = (element: HTMLElement | null) => {
  if (!element) return false;
  const {top, bottom} = element.getBoundingClientRect();
  return top >= (element.closest('dialog') ? 0 : 64) && bottom <= window.innerHeight;
};
const scenario = async (name: string, work: () => Promise<void>) => {
  answer = refuse;
  const app = createRoot(root);
  app.render(<DecisionFeedbackProvider scopeKey="test"><Page/></DecisionFeedbackProvider>);
  await wait(60);
  window.scrollTo(0, 0);
  try { await work(); results.push({name}); } catch (error) { results.push({name, error: String(error)}); }
  app.unmount();
  await wait(60);
};

await scenario('an error drawn at the top is shown to a person at the bottom', async () => {
  await press('delete');
  check(inView(alert()), 'The error stayed off screen');
});
await scenario('an error at the lower edge is shown in full', async () => {
  await press('publish');
  check(inView(alert()), 'The error stayed partly hidden');
});
await scenario('a second refusal is shown again', async () => {
  await press('delete');
  await press('delete');
  check(inView(alert()), 'The second error stayed off screen');
});
await scenario('a lost connection is shown as well', async () => {
  answer = () => Promise.reject(new TypeError('Failed to fetch'));
  await press('delete');
  check(inView(alert()), 'The connection error stayed off screen');
});
await scenario('an error inside a long dialog is shown', async () => {
  await press('open-modal');
  await press('inside');
  check(inView(alert()), 'The dialog error stayed off screen');
});
await scenario('the page does not move for a toast', async () => {
  const moved = await press('toast');
  check(alert() && moved < 1, 'The page moved for a message that was already visible');
});
await scenario('the page does not move when loading fails', async () => {
  const moved = await press('load');
  check(alert() && moved < 1, 'The page moved for a failed load');
});

document.getElementById('test-results')!.textContent = JSON.stringify(results);
