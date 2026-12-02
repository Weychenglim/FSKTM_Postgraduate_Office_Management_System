import assert from 'node:assert/strict';
import { getCapacityReassessments } from './capacityReassessmentsApi';

const previousFetch = globalThis.fetch;
const calls: { url: string; method: string }[] = [];
try {
  globalThis.fetch = (async (input, init) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET' });
    return new Response(JSON.stringify({ activeSemester: null, requests: [] }));
  }) as typeof fetch;
  assert.deepEqual(await getCapacityReassessments(), { activeSemester: null, requests: [] });
  await getCapacityReassessments(17);
  assert.deepEqual(calls, [
    { url: '/api/appointments/capacity-reassessments/', method: 'GET' },
    { url: '/api/appointments/capacity-reassessments/?studentId=17', method: 'GET' },
  ]);
} finally {
  globalThis.fetch = previousFetch;
}
