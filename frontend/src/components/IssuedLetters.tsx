/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Letter requests and issued letters (UC23): the student's "My letters" list
// and the office register of issued letters. Both show a letter from its saved
// copy, so it always carries the original reference number and date.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FeedbackTone } from './DecisionFeedback';
import { Ban, BellRing, Eye, FileDown, FileText, Printer, RotateCcw, Undo2, X } from 'lucide-react';
import { PortalButton, PortalConfirmModal, StatusBadge, type BadgeTone } from './PortalPrimitives';
import { PortalModal, useModalTitle } from './PortalModal';
import { LoadingState, ErrorState } from './StateViews';
import { AlertMessage } from './AlertMessage';
import { ApprovalProcess } from './ApprovalProcess';
import type { ApprovalStep } from '../utils/approvalProcess';
import { LetterPages } from './LetterPages';
import { SelectMenu, type SelectMenuOption } from './SelectMenu';
import { DateField } from './DateFields';
import { ListFiltersButton, ListSearch, ListToolbar, ListToolbarRow } from './ListToolbar';
import { WORKSPACE_PAGE_SIZE, WorkspacePagination, workspacePageSize } from './RequestWorkspacePrimitives';
import { MissingAppointmentLetters } from './MissingAppointmentLetters';
import { UnfinishedLetters } from './UnfinishedLetters';
import { GeneratedLetter, GeneratedLetterStatus, LetterRequestFilters } from '../types';
import {
  downloadLetterPdf,
  downloadLetterWord,
  fieldErrors,
  getLetterRequest,
  getLetterRequests,
  reissueAppointmentLetter,
  resendLetterNotification,
  revokeLetter,
  withdrawLetterRequest,
} from '../services';
import { isAppointmentLetter, letterClosing, letterDataFromIssued, openLetterWindow, printLetterInWindow, renderLetterBodyHtml } from '../utils/letterDocument';
import { canReissue, letterOrigin, recipientsLine } from '../utils/appointmentLetters';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { THIN_SCROLLBAR } from '../utils/scrollbar';

type OutputAction = 'view' | 'print' | 'pdf' | 'word';

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export const LETTER_STATUS_LABEL: Record<GeneratedLetterStatus, string> = {
  Pending: 'Pending',
  Issued: 'Issued',
  Rejected: 'Rejected',
  Withdrawn: 'Withdrawn',
  Revoked: 'Revoked',
};

const STATUS_TONE: Record<GeneratedLetterStatus, BadgeTone> = {
  Pending: 'warning',
  Issued: 'success',
  Rejected: 'danger',
  Withdrawn: 'neutral',
  Revoked: 'danger',
};

export const LetterStatusBadge: React.FC<{ status: GeneratedLetterStatus; replaced?: boolean }> = ({ status, replaced = false }) => (
  <StatusBadge tone={replaced ? 'neutral' : STATUS_TONE[status] ?? 'neutral'} className="px-2 py-0.5 rounded-md">
    {replaced ? 'Replaced' : LETTER_STATUS_LABEL[status] ?? status}
  </StatusBadge>
);

export const shortDate = (value: string | null | undefined) => (value ? formatMalaysiaDate(value) : '');

/** Who a letter is for and how long it is valid, e.g. "For Maybank · valid until 23 Jan 2027"; blank when neither applies. */
export function letterForLine(letter: Pick<GeneratedLetter, 'requestDetails' | 'validUntil' | 'status'>): string {
  const organisation = letter.requestDetails?.organisation;
  const validUntil = letter.status === 'Issued' && letter.validUntil ? `valid until ${shortDate(letter.validUntil)}` : '';
  return [organisation ? `For ${organisation}` : '', validUntil].filter(Boolean).join(' · ');
}

/** View, print and PDF for issued letters, with a per-row busy flag. */
export function useLetterOutput(onMessage: (message: string, tone?: FeedbackTone) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [viewing, setViewing] = useState<GeneratedLetter | null>(null);

  // Lists carry no wording, so the full letter is fetched first.
  const withWording = async (letter: GeneratedLetter) =>
    letter.content === undefined ? getLetterRequest(letter.id) : letter;

  const viewLetter = async (letter: GeneratedLetter) => {
    setBusy(`${letter.id}:view`);
    try {
      setViewing(await withWording(letter));
    } catch (err) {
      onMessage(errorText(err, 'Could not open this letter.'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const printLetter = async (letter: GeneratedLetter) => {
    // Opened during the click so pop-up blockers allow it; filled once loaded.
    const win = openLetterWindow();
    if (!win) {
      onMessage('Please allow pop-ups for this site to print the letter.', 'warning');
      return;
    }
    setBusy(`${letter.id}:print`);
    try {
      printLetterInWindow(win, letterDataFromIssued(await withWording(letter)));
    } catch (err) {
      win.close();
      onMessage(errorText(err, 'Could not open this letter.'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async (letter: GeneratedLetter) => {
    setBusy(`${letter.id}:pdf`);
    try {
      await downloadLetterPdf(letter);
    } catch (err) {
      onMessage(errorText(err, 'Could not download the PDF.'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const downloadWord = async (letter: GeneratedLetter) => {
    setBusy(`${letter.id}:word`);
    try {
      await downloadLetterWord(letter);
    } catch (err) {
      onMessage(errorText(err, 'Could not download the Word file.'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const isBusy = (letter: GeneratedLetter, action: OutputAction) => busy === `${letter.id}:${action}`;
  const closeView = () => setViewing(null);
  return { viewLetter, printLetter, downloadPdf, downloadWord, isBusy, viewing, closeView };
}

export type LetterNotice = { message: string; tone: FeedbackTone };

const NOTICE_TYPE = { success: 'success', danger: 'error', warning: 'warning', info: 'info' } as const;

/** The letter as it was issued, on A4 pages like the printed copy. Read only,
 *  except for any `actions` the caller adds to the footer. */
export const LetterView: React.FC<{
  letter: GeneratedLetter;
  onClose: () => void;
  actions?: React.ReactNode;
  notice?: LetterNotice | null;
  onDismissNotice?: () => void;
}> = ({
  letter,
  onClose,
  actions,
  notice,
  onDismissNotice,
}) => {
  const titleId = useModalTitle();
  const sentTo = recipientsLine(letter.recipients);
  return (
    <PortalModal isOpen onClose={onClose} labelledBy={titleId} className="max-w-4xl p-0 open:flex open:flex-col">
      <div className="drawer-header shrink-0">
        <div className="min-w-0">
          <h2 id={titleId} className="section-label truncate">{letter.templateName}</h2>
          <p className="mt-0.5 text-[11px] font-semibold text-slate-500 truncate">
            <span className="font-mono">{letter.referenceNumber}</span>
            {' · '}
            {letter.studentName || 'Unknown student'}
            {letter.matricNumber ? ` (${letter.matricNumber})` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <LetterStatusBadge status={letter.status} replaced={Boolean(letter.replacedById)} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-brand-navy transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-100/70 p-4 sm:p-6 space-y-4 ${THIN_SCROLLBAR}`}>
        {letter.status === 'Revoked' && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] font-semibold text-rose-700">
            {letter.replacedById
              ? `${letter.revokeReason || 'This letter was replaced by a newer one.'} It is no longer valid.`
              : `This letter was revoked${letter.revokeReason ? `: ${letter.revokeReason}` : '.'} It is no longer valid.`}
          </p>
        )}
        {sentTo && (
          <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[11.5px] font-semibold text-slate-600">
            Sent to {sentTo}.
          </p>
        )}
        <LetterPages
          reference={letter.referenceNumber}
          referenceText={letter.referenceNumber}
          date={letter.date}
          bodyHtml={renderLetterBodyHtml(letter.content ?? '')}
          malayBodyHtml={letter.contentMs?.trim() ? renderLetterBodyHtml(letter.contentMs) : undefined}
          closing={letterClosing(letter)}
        />
      </div>

      {notice && <AlertMessage className="mx-4 my-4 shrink-0 sm:mx-6" type={NOTICE_TYPE[notice.tone]} message={notice.message} onClose={onDismissNotice} />}

      <div className="drawer-footer shrink-0 flex-wrap">
        {actions}
        <PortalButton variant="secondary" onClick={onClose}>Close</PortalButton>
      </div>
    </PortalModal>
  );
};

const DAY = 24 * 60 * 60 * 1000;
const OFFICE = 'Postgraduate office';
const EXPIRY_WARNING_DAYS = 30;

/** Days until a letter's last valid day, counted in Malaysia; negative once it has passed. */
export function daysLeft(validUntil: string | null | undefined, today: Date = new Date()): number | null {
  if (!validUntil) return null;
  const end = Date.parse(`${validUntil}T23:59:59+08:00`);
  return Number.isFinite(end) ? Math.ceil((end - today.getTime()) / DAY) - 1 : null;
}

/** Where a request stands, as steps from sending it to the letter being ready. */
export function requestSteps(letter: GeneratedLetter, readyInDays?: number | null): ApprovalStep[] {
  if (isAppointmentLetter(letter.purpose)) {
    return [{ id: 'issued', label: 'Issued after your appointment was approved', state: 'completed', actorName: OFFICE, occurredAt: letter.decidedAt ?? undefined, description: `Reference ${letter.referenceNumber}.` }];
  }
  const sent: ApprovalStep = { id: 'submitted', label: 'Sent to the office', state: 'completed', actorName: 'You', occurredAt: letter.requestedAt, description: letter.note ? `Your note: ${letter.note}` : undefined };
  const wait = readyInDays ? `Usually ready in ${readyInDays} working day${readyInDays === 1 ? '' : 's'}. You are notified when it is decided.` : 'You are notified when it is decided.';
  if (letter.status === 'Pending') {
    return [sent, { id: 'office', label: 'With the office', state: 'current', description: wait }, { id: 'ready', label: 'Ready to download', state: 'upcoming' }];
  }
  if (letter.status === 'Withdrawn') {
    return [sent, { id: 'office', label: 'You withdrew it', state: 'cancelled', actorName: 'You', occurredAt: letter.withdrawnAt ?? undefined }, { id: 'ready', label: 'Ready to download', state: 'not_reached' }];
  }
  if (letter.status === 'Rejected') {
    return [
      sent,
      { id: 'office', label: 'Not approved', state: 'rejected', occurredAt: letter.decidedAt ?? undefined, actorName: letter.decidedBy || OFFICE, reason: letter.rejectReason || undefined },
      { id: 'ready', label: 'Ready to download', state: 'not_reached' },
    ];
  }
  const approved: ApprovalStep = { id: 'office', label: 'Approved', state: 'completed', occurredAt: letter.decidedAt ?? undefined, actorName: letter.decidedBy || OFFICE };
  if (letter.status === 'Revoked') {
    return [
      sent,
      approved,
      letter.replacedById
        ? { id: 'ready', label: 'Replaced by a newer copy', state: 'cancelled', actorName: OFFICE, occurredAt: letter.revokedAt ?? undefined, description: `${letter.revokeReason || 'A newer copy replaced it.'} It is no longer valid.` }
        : { id: 'ready', label: 'Revoked by the office', state: 'cancelled', actorName: OFFICE, occurredAt: letter.revokedAt ?? undefined, reason: letter.revokeReason || undefined },
    ];
  }
  return [sent, approved, { id: 'ready', label: 'Ready to view and download', state: 'completed', showRecordedDetails: false, description: `Reference ${letter.referenceNumber}.` }];
}

/** Requests still in play (waiting, or a letter that is valid) come first; the rest are history. */
export const isCurrentRequest = (letter: GeneratedLetter) => letter.status === 'Pending' || letter.status === 'Issued';

interface StudentLetterRequestsProps {
  letters: GeneratedLetter[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onMessage: (message: string, tone?: FeedbackTone) => void;
  /** A request changed, e.g. withdrawn. */
  onLetterChange?: (letter: GeneratedLetter) => void;
  /** Ask for the same letter again, starting from this request's answers. */
  onRequestAgain?: (letter: GeneratedLetter) => void;
  canRequestAgain?: (letter: GeneratedLetter) => boolean;
  /** How many working days each letter type usually takes, by template id. */
  readyInDays?: Record<string, number | null | undefined>;
}

/** The signed-in student's letter requests: where each one stands, and the letter once approved. */
export const StudentLetterRequests: React.FC<StudentLetterRequestsProps> = ({
  letters,
  loading,
  error,
  onRetry,
  onMessage,
  onLetterChange,
  onRequestAgain,
  canRequestAgain,
  readyInDays = {},
}) => {
  const { viewLetter, printLetter, downloadPdf, isBusy, viewing, closeView } = useLetterOutput(onMessage);
  const [withdrawing, setWithdrawing] = useState<GeneratedLetter | null>(null);
  const [withdrawSaving, setWithdrawSaving] = useState(false);
  const [view, setView] = useState<'current' | 'history'>('current');

  const confirmWithdraw = async () => {
    if (!withdrawing) return;
    setWithdrawSaving(true);
    try {
      const updated = await withdrawLetterRequest(withdrawing.id);
      onLetterChange?.(updated);
      onMessage(`Your request for a ${updated.templateName} was withdrawn.`);
    } catch (err) {
      onMessage(errorText(err, 'Could not withdraw the request.'), 'danger');
    } finally {
      setWithdrawSaving(false);
      setWithdrawing(null);
    }
  };

  const current = letters.filter(isCurrentRequest);
  const history = letters.filter((letter) => !isCurrentRequest(letter));
  const shown = view === 'current' ? current : history;
  const switchButton = (value: 'current' | 'history', label: string, count: number) => (
    <button
      key={value}
      type="button"
      aria-pressed={view === value}
      onClick={() => setView(value)}
      className={`card-value rounded-md px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy cursor-pointer ${view === value ? 'bg-white text-brand-navy shadow-sm' : 'text-slate-600 hover:bg-white/60'}`}
    >
      {label} ({count})
    </button>
  );

  return (
    <section id="student-letter-history" aria-label="My letters" className="app-card appointment-workspace-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 basis-64 flex-1">
          <h2 className="section-label">My letters</h2>
        </div>
        <div role="group" aria-label="Request views" className="flex w-fit flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
          {switchButton('current', 'Current', current.length)}
          {switchButton('history', 'History', history.length)}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading your requests…" />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : shown.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 card-description">
          {view === 'current'
            ? letters.length
              ? 'You have no pending requests or valid letters. Past requests are under History.'
              : 'You have not asked for any letters yet. Choose one under Request a letter.'
            : 'No past requests yet.'}
        </p>
      ) : (
        <ul className="space-y-4">
          {shown.map((letter) => {
            const left = letter.status === 'Issued' ? daysLeft(letter.validUntil) : null;
            const automatic = isAppointmentLetter(letter.purpose);
            return (
              <li key={letter.id}>
                <article aria-label={`${letter.templateName}${letter.requestDetails?.organisation ? ` for ${letter.requestDetails.organisation}` : ''}`} className="rounded-xl border border-slate-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-brand-navy">{letter.templateName}</h3>
                      <p className="card-description mt-0.5">
                        {[letter.requestDetails?.organisation ? `For ${letter.requestDetails.organisation}` : '', automatic ? letterOrigin(letter) : `Requested ${shortDate(letter.requestedAt)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <LetterStatusBadge status={letter.status} replaced={Boolean(letter.replacedById)} />
                  </div>
                  <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_16rem]">
                    <ApprovalProcess steps={requestSteps(letter, letter.templateId ? readyInDays[letter.templateId] : null)} title="Progress" />
                    <div className="space-y-3">
                      {letter.referenceNumber && (
                        <dl className="space-y-1">
                          <dt className="card-label">Reference</dt>
                          <dd className="font-mono text-[12.5px] font-semibold text-slate-800">{letter.referenceNumber}</dd>
                        </dl>
                      )}
                      {letter.status === 'Issued' && letter.validUntil && (
                        <dl className="space-y-1">
                          <dt className="card-label">Valid until</dt>
                          <dd className="text-[12.5px] font-semibold text-slate-800">{shortDate(letter.validUntil)}</dd>
                        </dl>
                      )}
                      {left !== null && left < 0 && (
                        <AlertMessage type="warning" message="This letter is no longer valid. Request a new one if you still need it." />
                      )}
                      {left !== null && left >= 0 && left <= EXPIRY_WARNING_DAYS && (
                        <AlertMessage type="warning" message={`It stops being valid ${left === 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}. Request again to renew it.`} />
                      )}
                      <div className="flex flex-wrap gap-2">
                        {letter.status === 'Pending' && (
                          <PortalButton size="sm" icon={Undo2} onClick={() => setWithdrawing(letter)}>Withdraw</PortalButton>
                        )}
                        {letter.status === 'Issued' && (
                          <>
                            <PortalButton size="sm" icon={Eye} isLoading={isBusy(letter, 'view')} onClick={() => void viewLetter(letter)}>View</PortalButton>
                            <PortalButton size="sm" icon={Printer} isLoading={isBusy(letter, 'print')} onClick={() => void printLetter(letter)}>Print</PortalButton>
                            <PortalButton size="sm" icon={FileDown} isLoading={isBusy(letter, 'pdf')} onClick={() => void downloadPdf(letter)}>PDF</PortalButton>
                          </>
                        )}
                        {!automatic && letter.status !== 'Pending' && onRequestAgain && (canRequestAgain ? canRequestAgain(letter) : true) && (
                          <PortalButton size="sm" variant={left !== null && left <= EXPIRY_WARNING_DAYS ? 'primary' : 'secondary'} icon={RotateCcw} onClick={() => onRequestAgain(letter)}>
                            Request again
                          </PortalButton>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {viewing && <LetterView letter={viewing} onClose={closeView} />}

      <PortalConfirmModal
        isOpen={withdrawing !== null}
        title="Withdraw this request?"
        message={withdrawing ? `The office will not process your request for a ${withdrawing.templateName}. You can request it again later.` : ''}
        confirmLabel="Withdraw"
        cancelLabel="Keep request"
        tone="warning"
        isLoading={withdrawSaving}
        onConfirm={() => void confirmWithdraw()}
        onCancel={() => setWithdrawing(null)}
      />
    </section>
  );
};

type RegisterStatus = 'Issued,Revoked' | 'Issued' | 'Revoked';

const REGISTER_STATUS_OPTIONS: SelectMenuOption<RegisterStatus>[] = [
  { value: 'Issued,Revoked', label: 'All issued letters', triggerLabel: 'All' },
  { value: 'Issued', label: 'Issued' },
  { value: 'Revoked', label: 'Revoked' },
];

type MadeBy = NonNullable<LetterRequestFilters['madeBy']>;

const MADE_BY_OPTIONS: SelectMenuOption<MadeBy>[] = [
  { value: '', label: 'All letters', triggerLabel: 'All' },
  { value: 'request', label: 'Student requests' },
  { value: 'automatic', label: 'Sent automatically' },
];

interface IssuedLettersRegisterProps {
  onMessage: (message: string, tone?: FeedbackTone) => void;
  /** Opens the Templates tab, to set up a missing appointment template. */
  onOpenTemplates?: () => void;
}

/** Office register of every issued letter: search, filter and view each one. */
export const IssuedLettersRegister: React.FC<IssuedLettersRegisterProps> = ({ onMessage, onOpenTemplates }) => {
  const [letters, setLetters] = useState<GeneratedLetter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<RegisterStatus>('Issued,Revoked');
  const [madeBy, setMadeBy] = useState<MadeBy>('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(WORKSPACE_PAGE_SIZE);
  const [reissuing, setReissuing] = useState<GeneratedLetter | null>(null);
  const [reissueSaving, setReissueSaving] = useState(false);
  const [revoking, setRevoking] = useState<GeneratedLetter | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revokeSaving, setRevokeSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [revocations, setRevocations] = useState(0);
  const latestLoad = useRef(0);
  const [notice, setNotice] = useState<LetterNotice | null>(null);
  const letterOpen = useRef(false);
  const report = (message: string, tone: FeedbackTone = 'success') => {
    if (letterOpen.current) setNotice({ message, tone });
    else onMessage(message, tone);
  };
  const { viewLetter, downloadWord, isBusy, viewing, closeView } = useLetterOutput(report);
  const viewingId = viewing?.id;

  useEffect(() => {
    letterOpen.current = viewingId !== undefined;
    setNotice(null);
  }, [viewingId]);

  const load = useCallback(() => {
    const loadId = ++latestLoad.current;
    setLoading(true);
    setError(null);
    getLetterRequests({ search, from, to, status: statusFilter, madeBy })
      .then((rows) => {
        if (loadId === latestLoad.current) setLetters(rows);
      })
      .catch((err) => {
        if (loadId === latestLoad.current) setError(errorText(err, 'Failed to load issued letters.'));
      })
      .finally(() => {
        if (loadId === latestLoad.current) setLoading(false);
      });
  }, [search, from, to, statusFilter, madeBy]);

  useEffect(() => {
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
  }, [load]);

  const filtersActive = Boolean(search || from || to || statusFilter !== 'Issued,Revoked' || madeBy);
  const moreFilters = [from, to, madeBy].filter(Boolean).length;
  const pageCount = Math.max(1, Math.ceil(letters.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = letters.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => setPage(1), [search, from, to, statusFilter, madeBy]);

  const reissue = async () => {
    if (!reissuing) return;
    setReissueSaving(true);
    try {
      const fresh = await reissueAppointmentLetter(reissuing.id);
      onMessage(`Reissued as ${fresh.referenceNumber}. ${reissuing.referenceNumber} has been revoked and replaced, and everyone named on the letter has been notified.`);
      setReissuing(null);
      closeView();
      load();
    } catch (err) {
      setReissuing(null);
      report(errorText(err, 'Could not reissue this letter.'), 'danger');
    } finally {
      setReissueSaving(false);
    }
  };

  // Revoking and resending are rare, so they sit in the letter view, not on each row.
  const openRevoke = (letter: GeneratedLetter) => {
    setRevokeReason('');
    setRevokeError(null);
    setRevoking(letter);
  };

  const revoke = async () => {
    if (!revoking) return;
    const reason = revokeReason.trim();
    if (!reason) {
      setRevokeError('Give the reason, so the student knows why the letter is no longer valid.');
      return;
    }
    setRevokeSaving(true);
    try {
      const revoked = await revokeLetter(revoking.id, reason);
      if (revoked.revokeNoticeDue) onMessage(`Revoked ${revoked.referenceNumber}. The notice could not be sent.`, 'danger');
      else onMessage(`Revoked ${revoked.referenceNumber}. ${revoked.studentName || 'The student'} has been notified of the reason.`);
      setRevocations((count) => count + 1);
      setRevoking(null);
      closeView();
      load();
    } catch (err) {
      const problem = fieldErrors(err).reason;
      if (problem) setRevokeError(problem);
      else {
        setRevoking(null);
        report(errorText(err, 'Could not revoke this letter.'), 'danger');
      }
    } finally {
      setRevokeSaving(false);
    }
  };

  const resend = async (letter: GeneratedLetter) => {
    setResending(true);
    setNotice(null);
    try {
      report((await resendLetterNotification(letter.id)).detail);
    } catch (err) {
      report(errorText(err, 'Could not send the notification again.'), 'danger');
    } finally {
      setResending(false);
    }
  };

  return (
    <div id="issued-letters-register" className="space-y-6">
      <UnfinishedLetters onMessage={onMessage} onFinished={load} refreshKey={revocations} />
      <MissingAppointmentLetters onMessage={onMessage} onMade={load} onOpenTemplates={onOpenTemplates} />

      <section aria-label="Issued letters" className="app-card readable-list space-y-4 p-4 sm:p-5">
        <ListToolbar>
          <ListToolbarRow>
            <ListSearch label="Search issued letters" placeholder="Search student, matric number, letter or reference" value={search} onChange={setSearch} />
            <SelectMenu<RegisterStatus>
              variant="filter"
              prefix="Status"
              aria-label="Filter by status"
              value={statusFilter}
              options={REGISTER_STATUS_OPTIONS}
              onChange={setStatusFilter}
            />
            <ListFiltersButton open={filtersOpen} active={moreFilters} onToggle={() => setFiltersOpen((open) => !open)} />
          </ListToolbarRow>
          {filtersOpen && (
            <ListToolbarRow>
              <DateField size="sm" clearable className="w-44" aria-label="Issued from" placeholder="Issued from" value={from} max={to || undefined} onChange={setFrom} />
              <DateField size="sm" clearable className="w-44" aria-label="Issued to" placeholder="Issued to" value={to} min={from || undefined} onChange={setTo} />
              <SelectMenu<MadeBy>
                variant="filter"
                prefix="Made by"
                aria-label="Filter by how the letter was made"
                value={madeBy}
                options={MADE_BY_OPTIONS}
                onChange={setMadeBy}
              />
              {moreFilters > 0 && (
                <PortalButton variant="ghost" size="md" onClick={() => { setFrom(''); setTo(''); setMadeBy(''); }}>
                  Clear filters
                </PortalButton>
              )}
            </ListToolbarRow>
          )}
        </ListToolbar>

        {loading && letters.length === 0 ? (
          <LoadingState message="Loading issued letters…" />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : letters.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-6 card-description">
            {filtersActive ? 'No letters match this search.' : 'No letters have been issued yet.'}
          </p>
        ) : (
          <>
            <table aria-label="Issued letters" className="data-table block table-fixed lg:table">
              <colgroup className="hidden lg:table-column-group">
                {[19, 18, 24, 13, 16, 10].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}
              </colgroup>
              <thead className="hidden lg:table-header-group">
                <tr className="data-thead bg-slate-50">
                  {['Reference', 'Student', 'Letter', 'Issued', 'Status', 'Action'].map((column) => <th key={column} scope="col" className="data-th">{column}</th>)}
                </tr>
              </thead>
              <tbody className="block space-y-3 lg:table-row-group lg:space-y-0">
                {pageRows.map((letter) => (
                  <tr key={letter.id} className="data-row grid grid-cols-2 rounded-xl border border-slate-200 py-2 lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0 lg:py-0">
                    <td className="data-td-strong col-span-2 block min-w-0 px-3 py-2 align-middle font-mono [overflow-wrap:anywhere] lg:table-cell lg:px-5 lg:py-4">{letter.referenceNumber}</td>
                    <td className="data-td col-span-2 block min-w-0 px-3 py-2 align-middle [overflow-wrap:anywhere] lg:col-span-1 lg:table-cell lg:px-5 lg:py-4">
                      <span className="card-label mb-1 block lg:hidden">Student</span>
                      <span className="block font-bold text-slate-800">{letter.studentName || 'Unknown student'}</span>
                      <span className="card-caption mt-0.5 block">{letter.matricNumber}</span>
                    </td>
                    <td className="data-td col-span-2 block min-w-0 px-3 py-2 align-middle [overflow-wrap:anywhere] lg:col-span-1 lg:table-cell lg:px-5 lg:py-4">
                      <span className="card-label mb-1 block lg:hidden">Letter</span>
                      <span className="block font-bold text-slate-800">{letter.templateName}</span>
                      <span className="card-caption mt-0.5 block">{letterForLine(letter) || letterOrigin(letter)}</span>
                    </td>
                    <td className="data-td block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                      <span className="card-label mb-1 block lg:hidden">Issued</span>
                      {shortDate(letter.issuedAt) || letter.date}
                      {letter.decidedBy && <span className="card-caption mt-0.5 block">by {letter.decidedBy}</span>}
                    </td>
                    <td className="data-td block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                      <span className="card-label mb-1 block lg:hidden">Status</span>
                      <LetterStatusBadge status={letter.status} replaced={Boolean(letter.replacedById)} />
                      {letter.status === 'Revoked' && letter.revokeReason && (
                        <p className={`card-caption mt-1 [overflow-wrap:anywhere] ${letter.replacedById ? '' : 'line-clamp-3 text-rose-700'}`}>
                          {letter.replacedById
                            ? letter.revokeReason.split('/').map((part, index) => <React.Fragment key={index}>{index > 0 && <>/<wbr /></>}{part}</React.Fragment>)
                            : `Reason: ${letter.revokeReason}`}
                        </p>
                      )}
                    </td>
                    <td className="data-td col-span-2 block min-w-0 px-3 py-2 align-middle lg:col-span-1 lg:table-cell lg:px-5 lg:py-4">
                      <PortalButton
                        variant="secondary"
                        size="sm"
                        icon={Eye}
                        className="whitespace-nowrap"
                        isLoading={isBusy(letter, 'view')}
                        aria-label={`View ${letter.referenceNumber}`}
                        onClick={() => void viewLetter(letter)}
                      >
                        View
                      </PortalButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="leading-normal">
              <WorkspacePagination
                showButtons
                page={currentPage}
                pageCount={pageCount}
                total={letters.length}
                noun="letters"
                onPage={setPage}
                pageSize={pageSize}
                onPageSize={(size) => {
                  setPageSize(workspacePageSize(size));
                  setPage(1);
                }}
              />
            </div>
          </>
        )}
      </section>

      {viewing && (
        <LetterView
          letter={viewing}
          onClose={closeView}
          notice={notice}
          onDismissNotice={() => setNotice(null)}
          actions={
            viewing.status === 'Issued' ? (
              <>
                <PortalButton variant="danger" icon={Ban} onClick={() => openRevoke(viewing)}>
                  Revoke
                </PortalButton>
                <PortalButton variant="secondary" icon={BellRing} isLoading={resending} onClick={() => void resend(viewing)}>
                  Resend notification
                </PortalButton>
                <PortalButton variant="secondary" icon={FileText} isLoading={isBusy(viewing, 'word')} onClick={() => void downloadWord(viewing)}>
                  Download Word
                </PortalButton>
                {canReissue(viewing) && (
                  <PortalButton variant="secondary" icon={RotateCcw} onClick={() => setReissuing(viewing)}>
                    Reissue with current details
                  </PortalButton>
                )}
              </>
            ) : undefined
          }
        />
      )}

      <PortalConfirmModal
        isOpen={revoking !== null}
        title="Revoke this letter?"
        message={
          <div className="space-y-3 text-left">
            <p>
              {revoking
                ? `${revoking.referenceNumber} will no longer be valid. ${revoking.studentName || 'The student'} is notified of the reason and can no longer print or download it.`
                : ''}
            </p>
            <label className="block">
              <span className="form-label block">Reason (shown to the student)</span>
              <textarea
                value={revokeReason}
                onChange={(e) => {
                  setRevokeReason(e.target.value);
                  setRevokeError(null);
                }}
                maxLength={500}
                rows={3}
                placeholder="For example: issued with the wrong programme. A corrected letter will follow."
                className={`form-control form-control-sm resize-none ${revokeError ? 'form-control-error' : ''}`}
              />
            </label>
            {revokeError && <p role="alert" className="text-[11px] font-semibold text-rose-600">{revokeError}</p>}
          </div>
        }
        confirmLabel="Revoke letter"
        tone="danger"
        isLoading={revokeSaving}
        onConfirm={() => void revoke()}
        onCancel={() => setRevoking(null)}
      />

      <PortalConfirmModal
        isOpen={reissuing !== null}
        title="Reissue this letter?"
        message={
          reissuing
            ? `A new ${reissuing.templateName} is issued with the current details and a new reference number. ${reissuing.referenceNumber} is revoked and replaced, and everyone named on the letter is notified.`
            : ''
        }
        confirmLabel="Reissue letter"
        tone="warning"
        isLoading={reissueSaving}
        onConfirm={() => void reissue()}
        onCancel={() => setReissuing(null)}
      />
    </div>
  );
};
