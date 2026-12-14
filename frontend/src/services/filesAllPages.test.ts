import assert from 'node:assert/strict';
import { getAllDocuments } from './filesApi';

const asked: string[] = [];
let total = 101;
globalThis.fetch = (async (url: RequestInfo | URL) => {
  const params = new URL(String(url), 'http://portal.test').searchParams;
  const offset = Number(params.get('offset'));
  const limit = Number(params.get('limit'));
  asked.push(`${offset}/${limit}`);
  const results = Array.from({ length: total }, (_, id) => ({ id })).slice(offset, offset + limit);
  return Response.json({ count: total, offset, limit, results });
}) as typeof fetch;

assert.deepEqual((await getAllDocuments({ view: 'all' })).map(file => file.id), Array.from({ length: 101 }, (_, id) => id));
assert.deepEqual(asked, ['0/100', '100/100']);

total = 0;
asked.length = 0;
assert.deepEqual(await getAllDocuments({ view: 'all' }), []);
assert.equal(asked.length, 1);
console.log('Every file of a student is listed.');
