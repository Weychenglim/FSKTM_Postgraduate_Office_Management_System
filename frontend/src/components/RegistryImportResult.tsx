/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IconHeading } from './IconHeading';
import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Check, Download } from 'lucide-react';
import { PortalButton } from './PortalPrimitives';
import { ImportSteps, IMPORT_STEPS } from './RegistryImportMatch';
import { derivedNotes, differenceWarning, plural, rowExplanation } from '../utils/registryImport';
import type { ImportCommitResponse, ImportPreviewRow } from '../types';

interface RegistryImportResultProps {
  result: ImportCommitResponse;
  busy: boolean;
  onDownloadReport: () => void;
  onFixRows: () => void;
  onDone: () => void;
}

const SHOWN_ROWS = 5;

const ResultList: React.FC<{ title: string; rows: ImportPreviewRow[] }> = ({ title, rows }) => {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold text-slate-700">{title} ({rows.length})</h4>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {(all ? rows : rows.slice(0, SHOWN_ROWS)).map((row) => {
          const warning = differenceWarning(row);
          const notes = [rowExplanation(row), ...derivedNotes(row)].filter(Boolean);
          return (
            <li key={row.line} className="px-4 py-3">
              <p className="text-sm font-semibold text-slate-800">
                {row.name || 'No name'} <span className="font-medium text-slate-500">{row.id || 'No ID'}</span>
              </p>
              {notes.map((note) => (
                <p key={note} className="mt-0.5 text-[13px] text-slate-500 [overflow-wrap:anywhere]">{note}</p>
              ))}
              {warning && (
                <p className="mt-0.5 flex items-start gap-1.5 text-[13px] font-semibold text-amber-700">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {warning}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN_ROWS && (
        <PortalButton size="sm" variant="ghost" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </PortalButton>
      )}
    </div>
  );
};

/** The last step of an import: what was created, and what still needs the office. */
export const RegistryImportResult: React.FC<RegistryImportResultProps> = ({
  result, busy, onDownloadReport, onFixRows, onDone,
}) => {
  const { rows } = result;
  const section = useRef<HTMLElement>(null);
  const created = rows.filter((row) => row.result === 'created');
  const emailNotSent = created.filter((row) => row.invitationSent === false);
  const emailsSent = created.length - emailNotSent.length;
  const notImported = rows.filter((row) => row.result === 'failed');
  const skipped = rows.filter((row) => row.result === 'skipped');

  useEffect(() => {
    section.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [result]);

  return (
    <section
      ref={section}
      tabIndex={-1}
      id="registry-import-result"
      aria-labelledby="registry-import-result-title"
      className="space-y-6 outline-none rounded-2xl border border-slate-200/80 bg-white p-6 text-left shadow-3xs"
    >
      <IconHeading
        as="h3"
        titleId="registry-import-result-title"
        title={created.length > 0 ? `${plural(created.length, 'account')} created` : 'No accounts created'}
        titleClassName="text-xl font-extrabold text-brand-navy"
        description={emailsSent > 0 ? `${plural(emailsSent, 'activation email')} sent` : undefined}
        descriptionClassName="text-sm text-slate-600"
        icon={
          <span className={`flex h-10 w-10 items-center justify-center rounded-full text-white ${created.length > 0 ? 'bg-emerald-600' : 'bg-rose-600'}`}>
            {created.length > 0 ? <Check className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
          </span>
        }
      />
      <ImportSteps current={IMPORT_STEPS.length} />

      {notImported.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-rose-700">
            <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
            {plural(notImported.length, 'row')} {notImported.length === 1 ? 'was' : 'were'} not imported
          </p>
          <PortalButton size="sm" variant="dangerSolid" isLoading={busy} onClick={onFixRows}>
            Fix {plural(notImported.length, 'row')}
          </PortalButton>
        </div>
      )}

      <ResultList title="Activation email not sent. Send it from the student's record" rows={emailNotSent} />
      <ResultList title="Already registered, so skipped" rows={skipped.filter((row) => row.status === 'Already Registered')} />
      <ResultList title="Repeated in the file, so skipped" rows={skipped.filter((row) => row.status === 'Duplicate In File')} />
      <ResultList title="Programme skipped" rows={skipped.filter((row) => row.status === 'Programme Skipped')} />
      <ResultList title="Email filled from the Student ID" rows={created.filter((row) => row.emailFilled)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PortalButton icon={Download} disabled={busy} onClick={onDownloadReport}>Download report</PortalButton>
        <PortalButton variant="primary" disabled={busy} onClick={onDone}>Done</PortalButton>
      </div>
    </section>
  );
};
