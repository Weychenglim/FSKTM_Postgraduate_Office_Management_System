import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TablePagination } from './RequestWorkspacePrimitives';

const props = { page: 1, pageCount: 1, total: 1, noun: 'families', pageSize: 10, onPage: () => {}, onPageSize: () => {} };
const fixed = renderToStaticMarkup(<TablePagination {...props} singularNoun="family" />);
assert.match(fixed, /aria-label="Rows per page"/);
assert.match(fixed, /Page 1 of 1 · 1 family/);
assert.equal((fixed.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
assert.equal(renderToStaticMarkup(<TablePagination {...props} total={0} />), '');

const adjustable = renderToStaticMarkup(
  <TablePagination {...props} page={2} pageCount={3} pageSize={10} total={25} noun="students" onPageSize={() => {}} />
);
assert.match(adjustable, /aria-label="Rows per page"/);
assert.match(adjustable, /Page 2 of 3 · 25 students/);
assert.match(adjustable, /aria-live="polite"/);
assert.doesNotMatch(adjustable, /<button[^>]*disabled=""/);

const allRows = renderToStaticMarkup(<TablePagination {...props} total={12} availableTotal={16} noun="tasks" />);
assert.match(allRows, /aria-label="Rows per page"/);
assert.match(allRows, /Page 1 of 1 · 12 of 16 tasks/);
assert.equal((allRows.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
