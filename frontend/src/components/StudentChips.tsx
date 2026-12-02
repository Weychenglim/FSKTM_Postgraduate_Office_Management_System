/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { GraduationCap } from 'lucide-react';
import type { StudentDisplayStatus } from '../types';
import { describeProgramme } from '../utils/programmeLabel';
import { StatusBadge } from './PortalPrimitives';
import type { SelectMenuOption } from './SelectMenu';

const ACADEMIC_TONE = {
  'Not started': 'neutral',
  Active: 'success',
  'On semester leave': 'warning',
  'Waiting for Senate': 'info',
  Graduated: 'info',
  Withdrawn: 'danger',
  Terminated: 'danger',
  'Passed away': 'neutral',
} as const;

export const StatusChip: React.FC<{ status: StudentDisplayStatus }> = ({ status }) => {
  const tone = ACADEMIC_TONE[status] ?? 'neutral';
  return <StatusBadge tone={tone} dot pulse={status === 'Active'}>{status}</StatusBadge>;
};

// Each programme keeps its own colour wherever it appears.
const PROGRAMME_TONES: Array<[RegExp, string]> = [
  [/data science/i, 'bg-amber-50 text-amber-600 border-amber-100'],
  [/cyber/i, 'bg-emerald-50 text-emerald-600 border-emerald-100'],
  [/artificial intelligence/i, 'bg-violet-50 text-violet-600 border-violet-100'],
  [/computer science/i, 'bg-blue-50 text-blue-600 border-blue-100'],
  [/software/i, 'bg-indigo-50 text-indigo-600 border-indigo-100'],
  [/information systems?/i, 'bg-purple-50 text-purple-600 border-purple-100'],
];

const programmeTone = (label: string) =>
  PROGRAMME_TONES.find(([pattern]) => pattern.test(label))?.[1] ?? 'bg-slate-50 text-slate-500 border-slate-200';

const ProgrammeIcon: React.FC<{ label: string; small?: boolean }> = ({ label, small = false }) => (
  <span
    className={`${small ? 'w-6 h-6 rounded-md' : 'w-8 h-8 rounded-lg'} border flex items-center justify-center shrink-0 ${programmeTone(label)}`}
  >
    <GraduationCap className={small ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
  </span>
);

// Dropdown entries read "Data Science / Master · Coursework" instead of the
// upper-case official name, the same way the table shows programmes.
export const programmeOption = (programme: string, note?: string): SelectMenuOption => {
  const { field, detail } = describeProgramme(programme);
  return {
    value: programme,
    label: field,
    description: [detail, note].filter(Boolean).join(' · '),
    leading: <ProgrammeIcon label={programme} small />,
  };
};

export const ProgrammeChip: React.FC<{ label: string }> = ({ label }) => {
  const { field, detail } = describeProgramme(label);

  return (
    <div className="flex items-center gap-2.5 text-left select-none" title={label}>
      <ProgrammeIcon label={label} />
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-brand-navy leading-snug">{field}</p>
        {detail && <p className="text-[12px] font-semibold text-slate-500 mt-0.5">{detail}</p>}
      </div>
    </div>
  );
};
