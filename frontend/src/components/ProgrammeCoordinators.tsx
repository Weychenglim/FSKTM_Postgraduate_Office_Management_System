import React from 'react';
import type { CoordinatorDelegation, CoordinatorDelegationOptions } from '../types/coordinatorDelegation';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { describeProgramme } from '../utils/programmeLabel';
import { initials } from '../utils/staffAccounts';
import { StatusBadge } from './PortalPrimitives';

const sameProgramme = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

export const ProgrammeCoordinators: React.FC<{
  options: CoordinatorDelegationOptions;
  grants: CoordinatorDelegation[];
}> = ({ options, grants }) => (
  <section aria-labelledby="programme-coordinators-title" className="app-card overflow-hidden shadow-3xs">
    <h2 id="programme-coordinators-title" className="section-label px-5 pt-5 sm:px-6">Programme coordinators</h2>
    <ul className="mt-4 grid divide-y divide-slate-100 border-t border-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
      {options.programmes.map((programme) => {
        const people = options.coordinators.filter((person) => sameProgramme(person.programme, programme));
        const acting = grants.filter((grant) => grant.status === 'ACTIVE' && sameProgramme(grant.programme, programme));
        const name = describeProgramme(programme).field;
        return (
          <li key={programme} aria-label={name} className="min-w-0 p-5 sm:p-6">
            <h3 className="text-[12.5px] font-bold uppercase tracking-wider text-slate-500">{name}</h3>
            {people.length ? (
              <ul className="mt-3 space-y-3">
                {people.map((person) => (
                  <li key={person.id} className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className="flex h-10 w-10 shrink-0 select-none items-center justify-center rounded-xl bg-indigo-50 text-[12.5px] font-extrabold text-indigo-700">{initials(person.name)}</span>
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p className="text-[14.5px] font-semibold text-slate-800">{person.name}</p>
                      {person.since && <p className="text-[13px] font-medium text-slate-500">Since {formatMalaysiaDate(person.since)}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[14px] font-medium text-slate-500">No coordinator assigned</p>
            )}
            {acting.map((grant) => (
              <div key={grant.id} className="mt-4 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="info">Acting</StatusBadge>
                  <span className="text-[13.5px] font-semibold text-slate-800 [overflow-wrap:anywhere]">{grant.coordinator.name}</span>
                </div>
                <p className="mt-1 text-[13px] font-medium text-slate-500">Until {formatMalaysiaDate(grant.endsOn)}</p>
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  </section>
);
