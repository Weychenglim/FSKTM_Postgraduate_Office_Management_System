import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
test('Office primary refresh is awaitable and supporting cancellation shares the dialog',()=>{const source=readFileSync(new URL('./OfficeSupervisorWorkspace.tsx',import.meta.url),'utf8');assert.match(source,/onProvidedRecordRefresh={reload}/);assert.match(source,/const reload=async/);assert.match(source,/<DecisionDialog/);assert.doesNotMatch(source,/const cancellationForm/);});
