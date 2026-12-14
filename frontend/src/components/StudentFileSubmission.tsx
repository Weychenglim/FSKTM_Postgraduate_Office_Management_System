/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A student's File Submission: one row for each document they hand in, grouped
// by research project stage with their own stage first. Each row sends its file
// in one step.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ChevronDown, FileText, FolderOpen, Loader2, Plus, Upload } from 'lucide-react';
import type { DocumentOptions, DocumentTypeOption, PortalDocument } from '../types';
import { addDocumentVersion, deleteDocument, downloadDocument, getAllDocuments, getDocumentOptions, uploadDocument } from '../services/filesApi';
import { fieldErrors } from '../services/apiClient';
import type { MySubmission } from '../services/submissionsApi';
import { getMySubmissions, sendSubmission } from '../services/submissionsApi';
import { APP_ROUTES, routeForDocument } from '../constants/routes';
import { addLabel, documentSlots, type DocumentSlot, type SlotTone } from '../utils/documentSlots';
import { acceptAttribute, acceptedKinds, fileProblem, titleFromFileName } from '../utils/documentUpload';
import { durationText } from '../utils/submissions';
import { PageHeader, PortalButton, PortalConfirmModal, PortalToast } from './PortalPrimitives';
import { toastDuration } from '../utils/toastDuration';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { OverflowMenu, type MenuAction } from './DocumentParts';

type Target = { slot: DocumentSlot | null; type: DocumentTypeOption };

const TONE: Record<SlotTone, string> = {
  due: 'font-semibold text-amber-700',
  late: 'font-semibold text-amber-700',
  sent: 'text-emerald-700',
  plain: 'text-slate-500',
  closed: 'font-semibold text-rose-700',
};

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const sendError = (err: unknown) => {
  const fields = fieldErrors(err);
  return fields.file || fields.type || errorText(err, 'Could not send the file.');
};
const keyOf = (target: Target) => target.slot?.key ?? `add-${target.type.code}`;

export const StudentFileSubmission: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [options, setOptions] = useState<DocumentOptions | null>(null);
  const [files, setFiles] = useState<PortalDocument[]>([]);
  const [submissions, setSubmissions] = useState<MySubmission[]>([]);
  const [serverNow, setServerNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [sending, setSending] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PortalDocument | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const picking = useRef<Target | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'danger' } | null>(
    typeof location.state?.message === 'string' ? { message: location.state.message, tone: 'success' } : null,
  );
  const showError = useCallback((message: string) => setToast({ message, tone: 'danger' }), []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    Promise.all([
      getDocumentOptions(),
      getAllDocuments({ view: 'all' }),
      getMySubmissions(),
    ])
      .then(([found, all, dated]) => {
        if (cancelled) return;
        setOptions(found);
        setFiles(all);
        setSubmissions(dated.submissions);
        setServerNow(new Date(dated.now).getTime() || Date.now());
      })
      .catch(err => !cancelled && setError(errorText(err, 'Could not load your documents.')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const from = `${location.pathname}${location.search}`;
  const openFile = (id: number, version?: number | null) => navigate(routeForDocument(id, version), { state: { from } });

  const send = async (file: File, target: Target) => {
    const problem = fileProblem(file, target.type, false, options?.maxBytes ?? 10 * 1024 * 1024);
    if (problem) {
      showError(problem);
      return;
    }
    const name = target.slot?.name ?? target.type.label;
    setSending(keyOf(target));
    try {
      if (target.slot?.submission) {
        const sent = await sendSubmission(target.slot.submission.id, file);
        setToast({ message: sent.lateBySeconds ? `${name} sent, ${durationText(sent.lateBySeconds)} late.` : `${name} sent, on time.`, tone: 'success' });
      } else if (target.slot?.document) {
        await addDocumentVersion(target.slot.document.id, file);
        setToast({ message: `New version of ${name} sent.`, tone: 'success' });
      } else {
        const title = target.type.onePerStudent ? target.type.label : titleFromFileName(file.name);
        await uploadDocument({ file, type: target.type.code, title, description: '', semester: '', students: [], acknowledgeWarnings: true });
        setToast({ message: `${name} sent.`, tone: 'success' });
      }
      setReload(value => value + 1);
    } catch (err) {
      showError(sendError(err));
    } finally {
      setSending(null);
    }
  };

  const choose = (target: Target) => {
    const input = picker.current;
    if (!input) return;
    picking.current = target;
    input.accept = acceptAttribute(acceptedKinds(target.type, false));
    input.click();
  };

  const dropZone = (key: string, target: Target | null) =>
    target && !sending
      ? {
          onDragOver: (event: React.DragEvent<HTMLElement>) => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setDropOn(key);
          },
          onDragLeave: (event: React.DragEvent<HTMLElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null);
          },
          onDrop: (event: React.DragEvent<HTMLElement>) => {
            event.preventDefault();
            setDropOn(null);
            const dropped = event.dataTransfer.files?.[0];
            if (dropped) void send(dropped, target);
          },
        }
      : {};

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteDocument(deleting.id);
      setToast({ message: `Deleted "${deleting.title}".`, tone: 'success' });
      setDeleting(null);
      setReload(value => value + 1);
    } catch (err) {
      setDeleting(null);
      showError(errorText(err, 'Could not delete this file.'));
    } finally {
      setBusy(false);
    }
  };

  const download = async (file: PortalDocument, sent: MySubmission | null) => {
    try {
      await downloadDocument(file, sent?.version ?? undefined, sent?.fileName ?? undefined);
    } catch (err) {
      showError(errorText(err, 'Could not download this file.'));
    }
  };

  const groups = options ? documentSlots(options.types, options.me?.stage ?? '', files, submissions, serverNow) : [];

  const row = (slot: DocumentSlot) => {
    const target = slot.type && slot.action ? { slot, type: slot.type } : null;
    const document = slot.document;
    const here = sending === slot.key;
    const menu: MenuAction[] = document
      ? [
          { label: 'Open', onSelect: () => openFile(document.id, slot.submission?.version) },
          { label: 'Download', onSelect: () => void download(document, slot.submission) },
          ...(document.permissions.canDelete && !slot.submission ? [{ label: 'Delete', danger: true, onSelect: () => setDeleting(document) }] : []),
        ]
      : [];
    const notes = slot.submission?.instructions ?? '';
    const notesOpen = notesFor === slot.key;
    return (
      <li
        key={slot.key}
        className={`px-4 py-3.5 transition-colors sm:px-5 ${dropOn === slot.key ? 'bg-indigo-50 ring-2 ring-inset ring-brand-navy' : ''}`}
        {...dropZone(slot.key, target)}
      >
        <div className="flex min-h-11 items-center gap-3.5">
        <span aria-hidden="true" className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 sm:flex">
          <FileText className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          {document ? (
            <Link to={routeForDocument(document.id, slot.submission?.version)} state={{ from }} className="block truncate text-[14.5px] font-bold text-brand-navy hover:underline">{slot.name}</Link>
          ) : (
            <p className="truncate text-[14.5px] font-bold text-brand-navy">{slot.name}</p>
          )}
          <p className={`mt-0.5 text-[12.5px] ${TONE[slot.tone]}`}>{slot.line}</p>
          {notes && (
            <button
              type="button"
              aria-expanded={notesOpen}
              aria-controls={`notes-${slot.key}`}
              onClick={() => setNotesFor(notesOpen ? null : slot.key)}
              className="mt-1 inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 cursor-pointer text-[11px] font-extrabold uppercase tracking-wider"
            >
              Instructions
              <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${notesOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {target && (
            <PortalButton
              variant={slot.action === 'Upload' && (slot.tone === 'due' || slot.tone === 'late') ? 'primary' : 'secondary'}
              icon={slot.action === 'Upload' ? Upload : undefined}
              isLoading={here}
              disabled={Boolean(sending) && !here}
              aria-label={`${slot.action} ${slot.name}`}
              className="w-24 sm:w-28"
              onClick={() => choose(target)}
            >
              {slot.action}
            </PortalButton>
          )}
          {menu.length ? <OverflowMenu label={`More for ${slot.name}`} actions={menu} /> : <span aria-hidden="true" className="h-10 w-10" />}
        </div>
        </div>
        {notes && notesOpen && (
          <p id={`notes-${slot.key}`} className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 px-4 py-3 text-[13px] leading-relaxed text-slate-700 [overflow-wrap:anywhere] sm:ml-[3.625rem]">
            {notes}
          </p>
        )}
      </li>
    );
  };

  if (params.get('tab') === 'letters') return <Navigate to={APP_ROUTES.lettersMine} replace />;

  return (
    <div className="space-y-6 pb-12 text-left font-sans">
      <PageHeader title="File Submission" />

      <input
        ref={picker}
        type="file"
        aria-label="Choose a file to send"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={event => {
          const chosen = event.target.files?.[0];
          event.target.value = '';
          if (chosen && picking.current) void send(chosen, picking.current);
        }}
      />

      {loading ? (
        <LoadingState message="Loading your documents..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setReload(value => value + 1)} />
      ) : !groups.length ? (
        <section className="app-card">
          <EmptyState icon={FolderOpen} title="Nothing to submit right now" />
        </section>
      ) : (
        <div className="space-y-7">
          {groups.map(group => {
            const add = group.addType ? { slot: null, type: group.addType } : null;
            const addKey = add ? keyOf(add) : '';
            return (
              <section key={group.key} aria-labelledby={`documents-${group.key}`} className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <h2 id={`documents-${group.key}`} className="text-[12.5px] font-bold uppercase tracking-wider text-slate-500">{group.label}</h2>
                  {group.now && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11.5px] font-bold text-indigo-800">Now</span>}
                </div>
                <div className="app-card overflow-hidden">
                  {group.rows.length > 0 && <ul className="divide-y divide-slate-100">{group.rows.map(row)}</ul>}
                  {add && (
                    <button
                      type="button"
                      disabled={Boolean(sending)}
                      onClick={() => choose(add)}
                      className={`flex min-h-18 w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 disabled:cursor-default disabled:opacity-60 sm:px-5 ${group.rows.length ? 'border-t border-slate-100' : ''} ${dropOn === addKey ? 'bg-indigo-50 ring-2 ring-inset ring-brand-navy' : ''}`}
                      {...dropZone(addKey, add)}
                    >
                      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center text-blue-700 sm:h-11 sm:w-11 sm:rounded-xl sm:border sm:border-dashed sm:border-blue-300 sm:bg-blue-50">
                        {sending === addKey ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
                      </span>
                      <span className="text-[14.5px] font-bold text-blue-700">{addLabel(add.type)}</span>
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <PortalConfirmModal
        isOpen={deleting !== null}
        title={`Delete "${deleting?.title ?? ''}"?`}
        message="It will be gone for everyone, including older versions. This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        tone="danger"
        isLoading={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
      <PortalToast message={toast?.message ?? null} tone={toast?.tone ?? 'success'} durationMs={toastDuration(toast?.tone)} onClose={() => setToast(null)} />
    </div>
  );
};
