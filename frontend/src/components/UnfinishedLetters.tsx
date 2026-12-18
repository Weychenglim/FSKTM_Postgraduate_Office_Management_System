/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Letters an ended appointment left behind, and revoked letters whose notice
// could not be sent (UC22). Shown only when there are some.

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { FeedbackTone } from './DecisionFeedback';
import { PortalButton } from './PortalPrimitives';
import { ErrorState } from './StateViews';
import type { UnfinishedLetter } from '../types';
import { finishLetters, getUnfinishedLetters } from '../services';
import { APPOINTMENT_ROLE, unfinishedLettersSummary } from '../utils/appointmentLetters';

interface UnfinishedLettersProps {
  onMessage: (message: string, tone?: FeedbackTone) => void;
  onFinished: () => void;
  /** Changes after a letter is revoked, so the list is read again. */
  refreshKey: number;
}

export const UnfinishedLetters: React.FC<UnfinishedLettersProps> = ({ onMessage, onFinished, refreshKey }) => {
  const [rows, setRows] = useState<UnfinishedLetter[]>([]);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    getUnfinishedLetters().then(setRows).catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (failed) return <ErrorState compact title="Revoked letters" message="Could not check for unfinished letters." onRetry={load} />;

  const summary = unfinishedLettersSummary(rows);
  if (!summary) return null;

  const finish = async () => {
    setSaving(true);
    try {
      const { left } = await finishLetters();
      setRows(left);
      if (left.length) onMessage(`${left.length} letter${left.length === 1 ? ' is' : 's are'} still unfinished. Try again later.`, 'danger');
      else onMessage('Everyone named on these letters has been notified.');
      onFinished();
    } catch (err) {
      onMessage(err instanceof Error ? err.message : 'Could not finish these letters.', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      role="status"
      aria-label="Unfinished letters"
      className="rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 flex flex-col md:flex-row md:items-center gap-4"
    >
      <AlertTriangle aria-hidden="true" className="w-5 h-5 shrink-0 text-amber-800" />
      <div className="flex-1 min-w-0 space-y-1">
        <p className="text-[13px] font-extrabold text-amber-950">{summary.title}</p>
        <ul className="space-y-1 text-[12px] font-semibold text-amber-900">
          {rows.map((row) => (
            <li key={row.letterId}>
              {row.studentName} ({row.matricNumber}), {APPOINTMENT_ROLE[row.kind]} {row.lecturerName}: {row.problem}
            </li>
          ))}
        </ul>
      </div>
      <PortalButton variant="primary" size="md" className="shrink-0" isLoading={saving} onClick={() => void finish()}>
        {summary.action}
      </PortalButton>
    </section>
  );
};
