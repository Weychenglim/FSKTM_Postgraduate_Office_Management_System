import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CoordinatorDelegation } from '../types/coordinatorDelegation';
import { ProgrammeCoordinators } from './ProgrammeCoordinators';

const DS = 'MASTER OF DATA SCIENCE (COURSEWORK)';
const CS = 'MASTER OF CYBER SECURITY (COURSEWORK)';
const AI = 'MASTER OF ARTIFICIAL INTELLIGENCE (COURSEWORK)';
const grant = (changes: Partial<CoordinatorDelegation>): CoordinatorDelegation => ({
  id: 1, programme: DS, coordinator: { id: 9, name: 'Dr. Nor Azlina binti Rahim' }, startsOn: '2026-12-01', endsOn: '2026-12-12',
  justification: 'Leave', status: 'ACTIVE', grantedBy: { id: 3, name: 'Office' }, createdAt: '2026-12-01T01:00:00Z',
  revokedAt: null, revokedBy: null, revocationReason: '', canRevoke: true, ...changes,
});
const html = renderToStaticMarkup(
  <ProgrammeCoordinators
    options={{
      programmes: [DS, CS, AI],
      coordinators: [
        { id: 7, name: 'Dr. Azman bin Othman', programme: DS, since: '2026-11-03' },
        { id: 9, name: 'Dr. Nor Azlina binti Rahim', programme: ` ${CS.toLowerCase()} `, since: null },
      ],
    }}
    grants={[grant({}), grant({ id: 2, status: 'SCHEDULED', coordinator: { id: 7, name: 'Later Person' } }), grant({ id: 3, status: 'EXPIRED', programme: AI })]}
  />,
);
const cards = Object.fromEntries(html.split('<li aria-label="').slice(1).map((part) => [part.slice(0, part.indexOf('"')), part]));
const card = (name: string) => cards[name] ?? '';

assert.match(html, /Programme coordinators/);
assert.deepEqual([...html.matchAll(/<li aria-label="([^"]+)"/g)].map((match) => match[1]), ['Data Science', 'Cyber Security', 'Artificial Intelligence'], 'one card per programme, in order');
assert.match(card('Data Science'), /Dr\. Azman bin Othman.*Since 03 Nov 2026/);
assert.match(card('Data Science'), />Acting<.*Dr\. Nor Azlina binti Rahim.*Until 12 Dec 2026/, 'an active grant shows who is acting');
assert.doesNotMatch(html, /Later Person/, 'a scheduled grant is not shown as acting yet');
assert.match(card('Cyber Security'), /Dr\. Nor Azlina binti Rahim/, 'programme names match whatever their case or spacing');
assert.doesNotMatch(card('Cyber Security'), /Since/, 'no start date when none was recorded');
assert.match(card('Artificial Intelligence'), /No coordinator assigned/);
assert.doesNotMatch(card('Artificial Intelligence'), />Acting</, 'an expired grant is not shown');

console.log('Programme coordinators: one card per programme');
