import assert from 'node:assert/strict';
import { getPublishedFaqQuestions } from './faqApi';

const questions = Array.from({ length: 101 }, (_, index) => `Question ${index + 1}`);
const asked: string[] = [];
let total = questions.length;
globalThis.fetch = (async (url: RequestInfo | URL) => {
  const params = new URL(String(url), 'http://portal.test').searchParams;
  asked.push(params.toString());
  assert.equal(params.get('status'), 'PUBLISHED');
  const page = Number(params.get('page') ?? 1);
  const pageSize = Number(params.get('pageSize'));
  const rows = questions.slice(0, total).slice((page - 1) * pageSize, page * pageSize);
  return Response.json({ count: total, page, pageSize, statusCounts: {}, results: rows.map(question => ({ question })) });
}) as typeof fetch;

const found = await getPublishedFaqQuestions();
assert.deepEqual(found, questions, 'A question on the second page must be in the list');
assert.equal(asked.length, 2);

total = 100;
asked.length = 0;
assert.equal((await getPublishedFaqQuestions()).length, 100);
assert.equal(asked.length, 1, 'One full page needs no second request');

total = 0;
assert.deepEqual(await getPublishedFaqQuestions(), []);
console.log('Every published question is listed.');
