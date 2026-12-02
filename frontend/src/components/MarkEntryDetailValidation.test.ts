import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('./MarkEntryDetail.tsx', import.meta.url), 'utf8');

test('submission validation stays beside the mark field', () => {
  assert.match(source, /aria-describedby=\{message \? `\$\{inputId\}-error` : undefined\}/);
  assert.match(source, /focusFeedback\(\{message: first\.message/);
  assert.doesNotMatch(source, /<PortalToast/);
});
