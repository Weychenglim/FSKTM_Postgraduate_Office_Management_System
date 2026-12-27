import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {AcademicSemester} from '../types/academicSemester';
import {canSetUpEvaluationPeriod, groupSemesterHistory, isPlanningDraft, operationalSemesterChoices, resolveOperationalSemester} from './academicSemesters';
import {malaysiaCalendarDay} from './malaysiaDateTime';

function semester(id: number, overrides: Partial<AcademicSemester> = {}): AcademicSemester {
  return {
    id, code: String(id), academicSession: '2026/2027', term: 'SEMESTER_I', label: `Semester ${id}`,
    startsOn: '2026-10-01', endsOn: '2099-03-01', lifecycleStatus: 'DRAFT', effectiveStatus: 'DRAFT',
    isActive: false, activatedAt: null, archivedAt: null, closedAt: null, ...overrides,
  };
}

const current = semester(1, {lifecycleStatus: 'ACTIVE', effectiveStatus: 'ACTIVE'});
const expired = semester(2, {lifecycleStatus: 'ACTIVE', effectiveStatus: 'EXPIRED', endsOn: '2025-03-01'});
const archived = semester(3, {lifecycleStatus: 'ARCHIVED', effectiveStatus: 'ARCHIVED'});
const draft = semester(4);
const obsolete = semester(5, {endsOn: '2020-03-01'});
const special = semester(6, {term: 'SPECIAL', startsOn: '2098-05-01'});

test('defaults use effective Active, nearest eligible Draft, previous, then empty', () => {
  assert.equal(resolveOperationalSemester([expired, current, draft], '')?.id, 1);
  assert.equal(resolveOperationalSemester([special, expired, draft, obsolete], '')?.id, 4);
  assert.equal(resolveOperationalSemester([expired, archived, obsolete], '')?.id, 2);
  assert.equal(resolveOperationalSemester([obsolete, archived], ''), null);
  assert.equal(resolveOperationalSemester([current, obsolete], '?semester=5')?.id, 5);
  for (const value of ['3', '99', '', '1x', '1.0']) {
    assert.equal(resolveOperationalSemester([current, archived], `?semester=${value}`), null);
  }
});

test('history scales without growing normal options and only the selected extra is shown', () => {
  const closed = Array.from({length: 30}, (_, index) => semester(10 + index, {
    lifecycleStatus: 'CLOSED', effectiveStatus: 'CLOSED',
    academicSession: `${2010 + Math.floor(index / 3)}/${2011 + Math.floor(index / 3)}`,
    startsOn: '2010-03-01', endsOn: '2010-06-01',
    term: index % 3 === 0 ? 'SPECIAL' : 'SEMESTER_II',
  }));
  for (const count of [1, 15, 30]) {
    const rows = [special, ...closed.slice(0, count), archived, draft, expired, current, obsolete, draft];
    const normal = operationalSemesterChoices(rows, null);
    assert.deepEqual(normal.groups.map(group => group.semesters.map(row => row.id)), [[1], [4, 6], [2]]);
    assert.equal(normal.history.length, count + 1);
    for (const id of count > 1 ? [10, 11, 2] : [10, 2]) {
      const selection = operationalSemesterChoices(rows, id);
      assert.equal(selection.groups.at(-1)?.label, id === 2 ? 'Previous' : 'Selected history');
      assert.equal(selection.groups.flatMap(group => group.semesters).filter(row => row.id >= 10).length, id === 2 ? 0 : 1);
    }
  }
  const groups = groupSemesterHistory(closed);
  assert.equal(groups.length, 10);
  assert.equal(groups[0][0], '2019/2020');
  assert.deepEqual(groups[0][1].map(row => row.id), [39, 38, 37]);
  assert.equal(operationalSemesterChoices([], null).groups.length, 0);
});

test('Malaysia midnight changes Draft eligibility after the inclusive semester end date', () => {
  const ending = semester(7, {endsOn: '2026-12-24'});
  const endDay = malaysiaCalendarDay(new Date('2026-12-24T15:59:59Z'));
  const nextDay = malaysiaCalendarDay(new Date('2026-12-24T16:00:00Z'));
  assert.equal(endDay, '2026-12-24');
  assert.equal(nextDay, '2026-12-25');
  assert.equal(isPlanningDraft(ending, endDay), true);
  assert.equal(isPlanningDraft(ending, nextDay), false);
  assert.equal(canSetUpEvaluationPeriod(expired), false);
  assert.equal(canSetUpEvaluationPeriod(draft), true);
  assert.equal(canSetUpEvaluationPeriod(obsolete), false);
});
