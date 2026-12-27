import assert from 'node:assert/strict';
import { test } from 'node:test';
import { semesterMenuOptions } from './semesterMenu';
import { semesterChoices } from './registrySemesters';

test('report shortcuts and every lifecycle remain selectable, including archived entries', () => {
  const options = [
    ...['active', 'all', 'unassigned'].map(value => ({value, label: value})),
    ...['DRAFT', 'EXPIRED', 'ACTIVE', 'CLOSED', 'ARCHIVED'].map(semesterStatus => ({
      value: semesterStatus, label: 'Same label', semesterStatus,
    })),
  ];
  const menu = semesterMenuOptions(options);
  assert.deepEqual(menu.map(item => item.value).sort(), options.map(item => item.value).sort());
  assert.deepEqual(menu.slice(0, 3), options.slice(0, 3));
  assert.deepEqual(menu.slice(3).map(item => [item.group, item.description]), [
    ['Current', 'Active'], ['Drafts', 'Draft'], ['Previous', 'Expired'],
    ['Previous', 'Closed'], ['Previous', 'Archived'],
  ]);
});

test('registry choices retain special and out-of-range terms without guessing lifecycle', () => {
  const choices = semesterChoices({special:true, keep:'1998/1999 Semester II'});
  const menu = semesterMenuOptions(choices);
  assert.deepEqual(menu.map(item => item.value), choices.map(item => item.value));
  assert.equal(menu.at(-1)?.group, '1998/1999');
  assert.ok(menu.every(item => !item.description));
});

test('session headings keep native values, disabled flags and file shortcuts', () => {
  const choices = [
    {value:'', label:'All semesters'}, {value:'4', label:'Semester I 2025/2026'},
    {value:'5', label:'Legacy label', disabled:true}, {value:'6', label:'2025/2026 Semester II'},
    {value:'none', label:'Not linked to a semester'},
  ];
  const menu = semesterMenuOptions(choices);
  assert.deepEqual(menu.map(item => item.value), ['', '4', '6', '5', 'none']);
  assert.equal(menu[3].disabled, true);
  assert.deepEqual(menu.map(item => item.group), [undefined, '2025/2026', '2025/2026', 'Semesters', undefined]);
});
