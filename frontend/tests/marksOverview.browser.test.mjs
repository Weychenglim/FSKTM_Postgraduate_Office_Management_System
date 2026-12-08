import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm, realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, relative, isAbsolute, basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {findMarksBrowser, withMarksBrowser} from './marksBrowserRunner.mjs';

// Run with: node --test tests/marksOverview.browser.test.mjs
// Uses an isolated headless profile and mocked HTTP responses; no live portal APIs.
test('mounted marks overview regressions', {timeout:120000}, async()=>{
  const executable = await findMarksBrowser();
  const directory=await mkdtemp(join(tmpdir(),'marks-overview-browser-'));
  const bundle=join(directory,'fixture.js');
  const server=createServer(async(req,res)=>{
    if(req.url==='/fixture.js') {
      res.setHeader('Content-Type','application/javascript');res.end(await readFile(bundle));
    } else {
      res.setHeader('Content-Type','text/html');
      if(req.url.startsWith('/frame')) res.end('<!doctype html><html><body><div id="root"></div><pre id="test-results">RUNNING</pre><script type="module" src="/fixture.js"></script></body></html>');
      else res.end('<!doctype html><html><body><iframe style="border:0;width:'+Number(new URL(req.url,'http://localhost').searchParams.get('width'))+'px;height:1200px" src="/frame"></iframe><pre id="test-results">RUNNING</pre><script>addEventListener("message",event=>{if(event.origin===location.origin&&event.data.type==="overview-fixture-results")document.getElementById("test-results").textContent=JSON.stringify(event.data.results)});</script></body></html>');
    }
  });
  try {
    await build({entryPoints:[fileURLToPath(new URL('./marksOverview.fixture.tsx',import.meta.url))],
      outfile:bundle,bundle:true,platform:'browser',format:'esm',jsx:'automatic',
      define:{'process.env.NODE_ENV':'"development"','import.meta.env':'{}'}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    await withMarksBrowser(executable, join(directory, 'profile'), async readResult => {
      for (const width of [1440, 390, 320]) {
        const checks = await readResult({
          url: `http://127.0.0.1:${server.address().port}/?width=${width}`,
          selector: '#test-results',
          width: Math.max(550, width + 40),
        });
        assert.equal(checks.length, 6, 'Every mounted scenario must finish');
        console.log(checks.map(check => `${check.error ? 'FAIL' : 'PASS'} ${check.name}${check.error ? `: ${check.error}` : ''}`).join('\n'));
        assert.deepEqual(checks.filter(check => check.error), [], 'Mounted browser regression failures');
      }
    });
  } finally {
    if (server.listening) await new Promise(resolve=>server.close(resolve));
    const target=await realpath(directory);
    const withinTemp=relative(await realpath(tmpdir()),target);
    assert.ok(!isAbsolute(withinTemp)&&!withinTemp.startsWith('..')&&basename(target).startsWith('marks-overview-browser-'),
      'Only remove this test run\'s isolated temporary directory');
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});








