/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { DialogShell } from './DocumentDialogs';
import { PortalButton } from './PortalPrimitives';
import { SelectMenu } from './SelectMenu';
import { Field, inputClass } from './StaffAccountForm';
import { PROGRAMME_OPTIONS } from '../constants/programmes';
import {
  importRowGroup,
  plural,
  problemText,
  rowProblem,
  skipNotice,
  type ImportRowField,
  type ImportSummary,
} from '../utils/registryImport';
import type { ImportPreviewRow } from '../types';

export type ImportRowFields = Record<ImportRowField, string>;

const fieldsOf = (row: ImportPreviewRow): ImportRowFields => ({
  id: row.id,
  name: row.name,
  programme: row.programme,
  email: row.email,
  phone: row.phone,
  intake: row.intake ?? '',
  semester: row.semester ?? '',
  nric: row.nric ?? '',
  passportNumber: row.passportNumber ?? '',
  address: row.address ?? '',
});

type Problems = Partial<Record<ImportRowField | 'form', string>>;

const problemsOf = (row: ImportPreviewRow): Problems => {
  const problem = importRowGroup(row) === 'fix' ? rowProblem(row) : null;
  return problem ? { [problem.field ?? 'form']: problemText(problem) } : {};
};

interface RowDialogProps {
  row: ImportPreviewRow;
  busy: boolean;
  onClose: () => void;
  /** Checks the row again. Resolves with the row when it still needs fixing. */
  onSave: (fields: ImportRowFields) => Promise<ImportPreviewRow | null>;
}

export const RegistryImportRowDialog: React.FC<RowDialogProps> = ({ row, busy, onClose, onSave }) => {
  const ids = useId();
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [problems, setProblems] = useState<Problems>(() => problemsOf(row));
  const inputId = (field: ImportRowField) => `${ids}-${field}`;
  // Only opening the form and a failed save move the cursor, never typing.
  const [checked, setChecked] = useState(problems);

  useEffect(() => {
    const wrongField = Object.keys(checked).find((key) => key !== 'form');
    if (wrongField) document.getElementById(`${ids}-${wrongField}`)?.focus();
  }, [ids, checked]);

  const showProblems = (found: Problems) => {
    setProblems(found);
    setChecked(found);
  };

  const change = (field: ImportRowField, value: string) => {
    setFields((current) => ({ ...current, [field]: value }));
    setProblems((current) => ({ ...current, [field]: undefined, form: undefined }));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const missing: Problems = {};
    if (!fields.id.trim()) missing.id = 'Student ID is missing.';
    if (!fields.name.trim()) missing.name = 'Name is missing.';
    if (Object.keys(missing).length > 0) {
      showProblems(missing);
      return;
    }
    try {
      const stillWrong = await onSave(fields);
      if (stillWrong) showProblems(problemsOf(stillWrong));
    } catch (err) {
      showProblems({ form: err instanceof Error ? err.message : 'The row could not be checked.' });
    }
  };

  const text = (field: ImportRowField, label: string) => (
    <Field id={inputId(field)} label={label} problem={problems[field]}>
      <input
        id={inputId(field)}
        type="text"
        autoComplete="off"
        value={fields[field]}
        onChange={(event) => change(field, event.target.value)}
        aria-invalid={problems[field] ? true : undefined}
        aria-describedby={problems[field] ? `${inputId(field)}-problem` : undefined}
        className={inputClass(problems[field])}
      />
    </Field>
  );

  return (
    <DialogShell
      title={importRowGroup(row) === 'fix' ? 'Fix student details' : 'Edit student details'}
      titleId={`${ids}-title`}
      isOpen
      busy={busy}
      wide
      onClose={onClose}
      footer={
        <>
          <PortalButton onClick={onClose} disabled={busy}>Cancel</PortalButton>
          <PortalButton type="submit" form={`${ids}-form`} variant="primary" isLoading={busy}>Save</PortalButton>
        </>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={(event) => void save(event)} className="space-y-4">
        {problems.form && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[14px] font-semibold text-rose-700">
            <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {problems.form}
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text('id', 'Student ID')}
          {text('name', 'Name')}
          <Field id={inputId('programme')} label="Programme" problem={problems.programme} className="sm:col-span-2">
            <SelectMenu
              id={inputId('programme')}
              value={PROGRAMME_OPTIONS.find((programme) => programme === fields.programme) ?? ''}
              options={PROGRAMME_OPTIONS.map((programme) => ({ value: programme, label: programme }))}
              placeholder="Select a programme"
              onChange={(programme) => change('programme', programme)}
              aria-label="Programme"
              aria-invalid={problems.programme ? true : undefined}
              aria-describedby={problems.programme ? `${inputId('programme')}-problem` : undefined}
            />
          </Field>
          {text('email', 'Email')}
          {text('phone', 'Phone (optional)')}
          {(row.intake || problems.intake) && text('intake', 'Intake (optional)')}
          {(row.semester || problems.semester) && text('semester', 'Current semester (optional)')}
          {text('nric', 'NRIC (optional)')}
          {text('passportNumber', 'Passport number (optional)')}
          <Field id={inputId('address')} label="Address (optional)" problem={problems.address} className="sm:col-span-2">
            <textarea
              id={inputId('address')}
              rows={2}
              value={fields.address}
              onChange={(event) => change('address', event.target.value)}
              aria-invalid={problems.address ? true : undefined}
              aria-describedby={problems.address ? `${inputId('address')}-problem` : undefined}
              className={`${inputClass(problems.address)} resize-none`}
            />
          </Field>
        </div>
      </form>
    </DialogShell>
  );
};

interface ConfirmDialogProps {
  isOpen: boolean;
  summary: ImportSummary;
  emailsFilled: number;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export const RegistryImportConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen, summary, emailsFilled, busy, error, onClose, onConfirm,
}) => {
  const titleId = useId();
  const { ready, fix } = summary;
  const skipped = skipNotice(summary);
  return (
    <DialogShell
      title={`Create ${plural(ready, 'student account')}?`}
      titleId={titleId}
      isOpen={isOpen}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <PortalButton onClick={onClose} disabled={busy}>Go back</PortalButton>
          <PortalButton variant="primary" isLoading={busy} onClick={onConfirm}>
            {busy ? 'Creating accounts…' : `Create ${plural(ready, 'account')}`}
          </PortalButton>
        </>
      }
    >
      <div className="space-y-2 text-[14px] text-slate-600">
        <p>{plural(ready, 'student')} will receive an activation email.</p>
        {emailsFilled > 0 && (
          <p>{plural(emailsFilled, 'email')} filled from the Student ID.</p>
        )}
        {skipped && <p>{skipped}</p>}
        {fix > 0 && (
          <p className="flex items-start gap-2 font-semibold text-rose-700">
            <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            {fix === 1 ? '1 row needs' : `${fix} rows need`} fixing and will not be imported.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 font-semibold text-rose-700">{error}</p>
        )}
      </div>
    </DialogShell>
  );
};
