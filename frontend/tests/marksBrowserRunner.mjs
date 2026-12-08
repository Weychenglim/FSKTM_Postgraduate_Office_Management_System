import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const commandTimeout = 30_000;

export async function findMarksBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    join(process.env.PROGRAMFILES || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  for (const candidate of candidates.filter(Boolean)) {
    try { await access(candidate); return candidate; } catch {}
  }
  throw new Error('Install Chrome or Edge, or set CHROME_PATH to run the Marks browser tests.');
}

export async function withMarksBrowser(executable, profile, run) {
  const browser = spawn(executable, [
    '--headless=new', '--disable-gpu', '--disable-background-networking', '--disable-component-update',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const stopped = once(browser, 'exit');
  // Observe launch errors even if setup is already unwinding.
  stopped.catch(() => {});
  let socket;
  let stderr = '';
  let nextId = 0;
  const debuggerAddress = Promise.withResolvers();
  browser.stderr.setEncoding('utf8').on('data', chunk => {
    stderr = (stderr + chunk).slice(-4000);
    const url = stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+)/)?.[1];
    if (url) debuggerAddress.resolve(url);
  });

  function receive(matches, description) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        socket.removeEventListener('message', onMessage);
      };
      const onMessage = ({ data }) => {
        const message = JSON.parse(data);
        if (!matches(message)) return;
        cleanup();
        if (message.error) reject(new Error(`${description}: ${message.error.message}`));
        else resolve(message.result);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`${description} timed out.\n${stderr}`));
      }, commandTimeout);
      socket.addEventListener('message', onMessage);
    });
  }

  function request(method, params = {}, sessionId) {
    const id = ++nextId;
    const received = receive(message => message.id === id, method);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    return received;
  }

  try {
    const discovery = AbortSignal.timeout(commandTimeout);
    const debuggerUrl = await Promise.race([
      debuggerAddress.promise,
      stopped.then(([code, signal]) => { throw new Error(`Browser exited (${signal ?? code}).\n${stderr}`); }),
      once(discovery, 'abort').then(() => { throw new Error(`Browser did not start.\n${stderr}`); }),
    ]);
    socket = new WebSocket(debuggerUrl);
    await once(socket, 'open', { signal: discovery });

    await run(async ({ url, selector, width, height = 1950, screenshot }) => {
      const { browserContextId } = await request('Target.createBrowserContext', { disposeOnDetach: true });
      try {
        const { targetId } = await request('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await request('Target.attachToTarget', { targetId, flatten: true });
        await request('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        await request('Page.enable', {}, sessionId);
        const loaded = receive(message => message.sessionId === sessionId && message.method === 'Page.loadEventFired', `Loading ${url}`);
        await Promise.all([loaded, request('Page.navigate', { url }, sessionId)]);
        const { result, exceptionDetails } = await request('Runtime.evaluate', {
          expression: `new Promise(resolve => {
            const report = () => {
              const value = document.querySelector(${JSON.stringify(selector)})?.textContent;
              if (value && value !== 'RUNNING') { observer.disconnect(); resolve(value); }
            };
            const observer = new MutationObserver(report);
            observer.observe(document, { childList: true, subtree: true, characterData: true });
            report();
          })`,
          awaitPromise: true,
          returnByValue: true,
        }, sessionId);
        if (exceptionDetails) throw new Error(`Could not read browser results for ${url}: ${exceptionDetails.text}`);
        if (screenshot) {
          const { data } = await request('Page.captureScreenshot', { format: 'png' }, sessionId);
          await writeFile(screenshot, Buffer.from(data, 'base64'));
        }
        return JSON.parse(result.value);
      } finally {
        await request('Target.disposeBrowserContext', { browserContextId });
      }
    });
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: ++nextId, method: 'Browser.close' }));
      const timeout = setTimeout(() => browser.kill('SIGKILL'), 5000);
      try { await stopped; } finally { clearTimeout(timeout); socket.close(); }
    } else {
      browser.kill('SIGKILL');
      await stopped.catch(() => {});
    }
  }
}
