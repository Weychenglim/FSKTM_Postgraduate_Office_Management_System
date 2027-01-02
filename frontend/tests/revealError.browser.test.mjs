import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {findMarksBrowser, withMarksBrowser} from './marksBrowserRunner.mjs';

// Run: node --test tests/revealError.browser.test.mjs
test('a refused change always shows its error on screen', {timeout: 120000}, async () => {
  const executable = await findMarksBrowser();
  const directory = await mkdtemp(join(tmpdir(), 'reveal-error-'));
  const server = await createServer({configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), cacheDir: join(directory, 'vite-cache'),
    logLevel: 'error', server: {host: '127.0.0.1', port: 0, hmr: false, watch: null},
    plugins: [{name: 'reveal-error-fixture', configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        if (new URL(req.url, 'http://localhost').pathname !== '/reveal-error-test') return next();
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><html><head><link rel="stylesheet" href="/src/index.css"></head><body><div id="root"></div><pre id="test-results" hidden>RUNNING</pre><script type="module" src="/tests/revealError.fixture.tsx"></script></body></html>');
      });
    }}, tailwindcss()]});
  try {
    await server.listen();
    await withMarksBrowser(executable, join(directory, 'profile'), async open => {
      for (const [width, height] of [[1440, 900], [1366, 650], [390, 700]]) {
        const results = await open({url: `${server.resolvedUrls.local[0]}reveal-error-test`, selector: '#test-results', width, height});
        console.log(results.map(row => `${row.error ? 'FAIL' : 'PASS'} ${width}px ${row.name}${row.error ? `: ${row.error}` : ''}`).join('\n'));
        assert.equal(results.length, 7);
        assert.deepEqual(results.filter(row => row.error), []);
      }
    });
  } finally {
    await server.close();
    await rm(directory, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
  }
});
