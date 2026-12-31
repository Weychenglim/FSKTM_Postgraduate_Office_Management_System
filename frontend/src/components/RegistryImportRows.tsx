/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertCircle, AlertTriangle, Check } from 'lucide-react';
import { PortalButton } from './PortalPrimitives';
import { describeProgramme } from '../utils/programmeLabel';
import { differenceWarning, importRowGroup, rowExplanation, rowProblem } from '../utils/registryImport';
import type { ImportPreviewRow } from '../types';

interface RegistryImportRowsProps {
  rows: ImportPreviewRow[];
  emptyText: string;
  busy: boolean;
  onEdit: (row: ImportPreviewRow) => void;
}

const SKIPPED_LABELS: Partial<Record<ImportPreviewRow['status'], string>> = {
  'Already Registered': 'Already registered',
  'Duplicate In File': 'Repeated',
  'Programme Skipped': 'Skipped',
};

const Missing: React.FC<{ children: string }> = ({ children }) => (
  <span className="text-sm font-semibold italic text-rose-600">{children}</span>
);

const RowCheck: React.FC<{ row: ImportPreviewRow }> = ({ row }) => {
  const warning = differenceWarning(row);
  const group = importRowGroup(row);
  if (group === 'fix') {
    return (
      <span className="flex items-start gap-1.5 text-sm font-semibold text-rose-700">
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        {rowProblem(row)?.message ?? row.status}
      </span>
    );
  }
  if (group === 'ready') {
    return (
      <span className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
        <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
        Ready
      </span>
    );
  }
  return (
    <>
      <span className="block text-sm font-semibold text-slate-700">{SKIPPED_LABELS[row.status]}</span>
      <span className="table-note">{rowExplanation(row)}</span>
      {warning && (
        <span className="mt-1 flex items-start gap-1.5 text-[13px] font-semibold text-amber-700">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {warning}
        </span>
      )}
    </>
  );
};

/** The checked rows of an import. Rows to fix are marked in red with what is wrong. */
export const RegistryImportRows: React.FC<RegistryImportRowsProps> = ({ rows, emptyText, busy, onEdit }) => (
  <div className="portal-table overflow-hidden rounded-xl border border-slate-200">
    <table className="data-table">
      <thead>
        <tr className="data-thead bg-slate-50">
          <th scope="col" className="data-th hidden sm:table-cell">Student ID</th>
          <th scope="col" className="data-th">Student</th>
          <th scope="col" className="data-th hidden md:table-cell">Programme</th>
          <th scope="col" className="data-th">Check</th>
          <th scope="col" className="data-th"><span className="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={5} className="data-td text-center">{emptyText}</td>
          </tr>
        )}
        {rows.map((row) => {
          const wrong = importRowGroup(row) === 'fix';
          const programme = describeProgramme(row.programme);
          const studentId = row.id || <Missing>No ID</Missing>;
          return (
            <tr
              key={row.line}
              data-import-row={importRowGroup(row)}
              className={`border-b border-slate-100 last:border-b-0 ${
                wrong ? 'bg-rose-50 shadow-[inset_4px_0_0_#e11d48]' : 'hover:bg-slate-50/50'
              }`}
            >
              <td className="data-td hidden sm:table-cell tabular-nums">
                {studentId}
                {row.idInFile && <span className="table-note">In the file: {row.idInFile}</span>}
              </td>
              <td className="data-td">
                {row.name ? <span className="table-primary">{row.name}</span> : <Missing>No name</Missing>}
                <span className="table-note whitespace-nowrap sm:hidden">{studentId}</span>
                {row.emailFilled && <span className="table-note">Email from Student ID: {row.email}</span>}
              </td>
              <td className="data-td hidden md:table-cell">
                {row.programme ? programme.field : <Missing>No programme</Missing>}
                {programme.detail && <span className="table-note whitespace-nowrap">{programme.detail}</span>}
                {row.programmeInFile && <span className="table-note">In the file: {row.programmeInFile}</span>}
              </td>
              <td className="data-td"><RowCheck row={row} /></td>
              <td className="data-td w-px text-right">
                <PortalButton
                  size="sm"
                  variant={wrong ? 'danger' : 'secondary'}
                  disabled={busy}
                  onClick={() => onEdit(row)}
                  aria-label={`${wrong ? 'Fix' : 'Edit'} ${row.name || row.id || 'this row'}`}
                >
                  {wrong ? 'Fix' : 'Edit'}
                </PortalButton>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
