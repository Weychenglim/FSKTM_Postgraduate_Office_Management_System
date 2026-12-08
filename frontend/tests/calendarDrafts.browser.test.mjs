import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm, access, realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, relative, isAbsolute, basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const viewportWidths = [1440, 390, 320];
const browserTimeoutMs = 45_000;
const browserShutdownMs = 5_000;
const setupTimeoutMs = 15_000;

async function runViewport(executable, profile, url, width, results) {
  const browser = spawn(executable, [
    '--headless=new', '--disable-gpu', '--disable-background-networking', '--disable-component-update',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    '--dump-dom', '--virtual-time-budget=15000',
    `--user-data-dir=${profile}`, url,
  ], {stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
  let stderr = '';
  let debuggerUrl;
  browser.stderr.setEncoding('utf8').on('data', chunk => {
    stderr = (stderr + chunk).slice(-4000);
    debuggerUrl ??= stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+)/)?.[1];
  });
  const exited = once(browser, 'exit');
  try {
    return await Promise.race([
      results,
      exited.then(([code, signal]) => {
        throw new Error(`Chrome exited before reporting calendar results at ${width}px (${signal ?? code}).\n${stderr}`);
      }),
      delay(browserTimeoutMs, null, {ref: false}).then(() => {
        throw new Error(`Calendar fixture did not report results at ${width}px within ${browserTimeoutMs}ms.\n${stderr}`);
      }),
    ]);
  } finally {
    // Close the isolated browser and its subprocesses before removing its profile.
    let socket;
    try {
      if (debuggerUrl && browser.exitCode === null && browser.signalCode === null) {
        const signal = AbortSignal.timeout(browserShutdownMs);
        socket = new WebSocket(debuggerUrl);
        await once(socket, 'open', {signal});
        socket.send(JSON.stringify({id: 1, method: 'Browser.close'}));
        await Promise.race([exited, once(signal, 'abort')]);
      }
    } catch (error) {
      // Chrome can exit while opening the shutdown connection.
      if (browser.exitCode === null && browser.signalCode === null) {
        console.warn(`Chrome needed forced shutdown at ${width}px: ${error.message}`);
      }
    } finally {
      socket?.close();
      if (browser.exitCode === null && browser.signalCode === null) browser.kill('SIGKILL');
      // The result race already reports a browser launch error.
      await exited.catch(() => {});
    }
  }
}

// Run with: node --test tests/calendarDrafts.browser.test.mjs
// Uses an isolated headless profile and mocked HTTP responses; no live portal APIs.
test('mounted calendar draft regressions', {
  timeout: viewportWidths.length * (browserTimeoutMs + browserShutdownMs) + setupTimeoutMs,
}, async()=>{
  const browsers=[process.env.CHROME_PATH,
    join(process.env.PROGRAMFILES||'C:/Program Files','Google/Chrome/Application/chrome.exe'),
    join(process.env['PROGRAMFILES(X86)']||'C:/Program Files (x86)','Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
  let executable;
  for(const browser of browsers) {try {await access(browser);executable=browser;break;} catch {}}
  assert.ok(executable,'Install Chrome/Edge or set CHROME_PATH to run the mounted browser regressions.');
  const directory=await mkdtemp(join(tmpdir(),'calendar-drafts-browser-'));
  const bundle=join(directory,'fixture.js');
  let viewport;
  const server=createServer(async(req,res)=>{
    const url = new URL(req.url, 'http://localhost');
    const currentViewport = viewport;
    if (req.method === 'POST' && url.pathname === '/results' && url.searchParams.get('width') === String(currentViewport?.width)) {
      req.setEncoding('utf8');
      let body = '';
      for await (const chunk of req) body += chunk;
      res.writeHead(204).end();
      currentViewport.resolve(body);
    } else if(req.url==='/fixture.js') {
      res.setHeader('Content-Type','application/javascript');res.end(await readFile(bundle));
    } else {
      res.setHeader('Content-Type','text/html');
      if(req.url.startsWith('/frame')) res.end('<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
      else res.end(`<!doctype html><html><body>
        <iframe style="border:0;width:${Number(url.searchParams.get('width'))}px;height:1200px" src="/frame"></iframe>
        <script>
          addEventListener('message', event => {
            if (event.origin === location.origin && event.source === document.querySelector('iframe').contentWindow &&
                event.data.type === 'calendar-fixture-results') {
              navigator.sendBeacon('/results' + location.search, JSON.stringify(event.data.results));
            }
          });
        </script></body></html>`);
    }
  });
  try {
    const baseline=process.env.CALENDAR_BASELINE==='1';
    const originalSources=new Set(['TimelineManagement.tsx','TimelineAddEventsModal.tsx','AddTimelineEntryDrawer.tsx','EditTimelineEntryDrawer.tsx','UploadTimelineDrawer.tsx']);
    await build({entryPoints:[fileURLToPath(new URL('./calendarDrafts.fixture.tsx',import.meta.url))],
      outfile:bundle,bundle:true,platform:'browser',format:'esm',jsx:'automatic',
      define:{'process.env.NODE_ENV':'"development"','import.meta.env':'{}'},
      plugins:baseline?[{name:'task-one-original-sources',setup(build){build.onLoad({filter:/[\\/]src[\\/]components[\\/].*\.tsx$/},async args=>{
        const name=basename(args.path);
        if(!originalSources.has(name))return;
        return {contents:await readFile(fileURLToPath(new URL(`../../.superpowers/sdd/phase-four-setup/task1-baseline/${name}`,import.meta.url)),'utf8'),loader:'tsx',resolveDir:join(fileURLToPath(new URL('../src/components/',import.meta.url)))};
      });}}]:[]});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    for (const width of viewportWidths) {
      const {promise, resolve} = Promise.withResolvers();
      viewport = {width, resolve};
      const url = `http://127.0.0.1:${server.address().port}/?width=${width}`;
      const result = await runViewport(executable, join(directory, 'profile-' + width), url, width, promise);
      const checks = JSON.parse(result);
      assert.equal(checks.length, 33, `Every mounted scenario must finish at ${width}px`);
      console.log(checks.map(check => `${check.error ? 'FAIL' : 'PASS'} ${width}px ${check.name}${check.error ? `: ${check.error}` : ''}`).join('\n'));
      assert.deepEqual(checks.filter(check => check.error), [], `Mounted browser regression failures at ${width}px`);
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    const target=await realpath(directory);
    const withinTemp=relative(await realpath(tmpdir()),target);
    assert.ok(!isAbsolute(withinTemp)&&!withinTemp.startsWith('..')&&basename(target).startsWith('calendar-drafts-browser-'),
      'Only remove this test run\'s isolated temporary directory');
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});

