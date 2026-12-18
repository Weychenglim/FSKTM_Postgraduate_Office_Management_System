/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Info,
  Minus,
  Paperclip,
  Pencil,
  Presentation,
  Send,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnnouncementList } from './AnnouncementList';
import { AnnouncementLoading, AnnouncementPage } from './AnnouncementPage';
import { useListState } from './ListState';
import { PortalButton, PortalConfirmModal, PortalToast, StatusBadge, getStatusBadgeTone } from './PortalPrimitives';
import { toastDuration } from '../utils/toastDuration';
import { DateTimeField } from './DateFields';
import { todayInMalaysia } from '../utils/dateFields';
import { RecordPage } from './RecordPage';
import { LoadingState, ErrorState } from './StateViews';
import { APP_ROUTES, routeForAnnouncement } from '../constants/routes';
import { AnnouncementAudienceOptions, AnnouncementItem } from '../types';
import {
  fieldErrors,
  getAnnouncements,
  getAnnouncementAudienceOptions,
  getAnnouncementRecipientCount,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  downloadAnnouncementAttachment,
} from '../services';
import { ApiError } from '../services/apiClient';
import { formatScheduleMoment, isScheduledFor, scheduleProblem, scheduleTime, timeMissing } from '../utils/announcementSchedule';
import { toMalaysiaDateTimeLocalValue } from '../utils/malaysiaDateTime';
import { audiencesOf, toggleAudience } from '../utils/announcementAudience';
import { AUDIENCE_LABEL, programmeName, type AnnouncementView } from '../utils/announcementList';

// AnnouncementItem now lives in src/types.

// Target-audience choices. Several groups can be picked; Everyone stands alone.
const AUDIENCE_CHOICES: { value: AnnouncementItem['target']; label: string; icon: LucideIcon }[] = [
  { value: 'All', label: 'Everyone', icon: Users },
  { value: 'All Students', label: 'Students', icon: GraduationCap },
  { value: 'Lecturers', label: 'Lecturers', icon: Presentation },
  { value: 'Staff', label: 'Staff', icon: Building2 },
  { value: 'Coordinators', label: 'Coordinators', icon: ClipboardCheck },
];

const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

// Multi-select chips for programme and intake targeting; none selected means all.
const ChipToggleGroup: React.FC<{
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  emptyText: string;
  labelFor?: (value: string) => string;
}> = ({ label, options, selected, onToggle, emptyText, labelFor = (value) => value }) => (
  <div className="space-y-1.5">
    <span className="form-label block">{label}</span>
    {options.length === 0 ? (
      <p className="text-[10px] text-slate-400 font-semibold">{emptyText}</p>
    ) : (
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(option)}
              title={option}
              className={`px-3 py-1.5 rounded-lg border text-[10px] font-bold transition cursor-pointer ${
                on ? 'bg-brand-navy text-white border-brand-navy' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {labelFor(option)}
            </button>
          );
        })}
      </div>
    )}
  </div>
);

// Headline, audience, priority, content, publish time, programmes, intakes
// and the attachment removal, in that order.
const formSnapshot = (values: unknown[]) => JSON.stringify(values);
const EMPTY_FORM = formSnapshot(['', [], 'Info', '', '', '', [], [], false]);

type PendingPublish = { draft: AnnouncementItem | null; count: number | null; schedule: boolean };

export const AnnouncementManagement: React.FC = () => {
  // --- 1. Notification Toast and State Manager ---
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'danger' } | null>(null);
  const showToast = (message: string) => setToast({ message, tone: 'success' });
  const showProblem = (message: string) => setToast({ message, tone: 'danger' });

  const navigate = useNavigate();
  const { pathname } = useLocation();
  const openId = matchPath(`${APP_ROUTES.announcements}/:announcementId`, pathname)?.params.announcementId ?? null;

  // --- View state: 'create' (draft form) vs 'history' (the list, or one announcement) ---
  const [view, setView] = useState<'create' | 'history'>('history');
  const [statusView, setStatusView] = useListState<AnnouncementView>('Announcements', 'view', 'Active');

  // --- 2. Live Broadcast History Data store (loaded from announcementsApi) ---
  const [historyItems, setHistoryItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnnouncements = useCallback(() => {
    setLoading(true);
    setError(null);
    getAnnouncements()
      .then(setHistoryItems)
      .catch((e) => {
        // A stale list would keep offering Publish/Delete on items that may
        // already have changed, so clear it and show the error instead.
        setHistoryItems([]);
        setError(e instanceof Error ? e.message : 'Failed to load announcements.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAnnouncements();
  }, [loadAnnouncements]);

  // --- 3. Draft Form States ---
  const [headline, setHeadline] = useState('');
  const [targetAudiences, setTargetAudiences] = useState<AnnouncementItem['target'][]>([]);
  const [priorityLevel, setPriorityLevel] = useState<'Urgent' | 'Info' | 'General'>('Info');
  const [contentBody, setContentBody] = useState('');
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // What the form held when it was opened, so leaving it asks before
  // discarding changes.
  const initialDraft = useRef(EMPTY_FORM);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // When set, the form edits an existing announcement (PATCH) instead of creating one.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<AnnouncementItem['status']>('Draft');
  // Publish time (datetime-local, Malaysia time; empty = publish when saved)
  // and registry targeting for student announcements.
  const [publishAtInput, setPublishAtInput] = useState('');
  const [expiresAtInput, setExpiresAtInput] = useState('');
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  // Required fields left empty, marked on the form (UC30 EF1).
  const [missing, setMissing] = useState<{ title?: boolean; content?: boolean }>({});
  const [targetProgrammes, setTargetProgrammes] = useState<string[]>([]);
  const [targetIntakes, setTargetIntakes] = useState<string[]>([]);
  const [audienceOptions, setAudienceOptions] = useState<AnnouncementAudienceOptions | null>(null);
  const [audienceFailed, setAudienceFailed] = useState(false);
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [recipientProblem, setRecipientProblem] = useState('');
  const [existingAttachmentName, setExistingAttachmentName] = useState<string | null>(null);
  const [removeExistingAttachment, setRemoveExistingAttachment] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AnnouncementItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<AnnouncementItem | null>(null);
  const [pendingPublish, setPendingPublish] = useState<PendingPublish | null>(null);

  // The office picks any group. Coordinators and lecturers always send to their own students.
  const scope = audienceOptions?.scope ?? 'office';
  const ownStudents = scope !== 'office';
  const sendTo = useMemo<AnnouncementItem['target'][]>(
    () => (ownStudents ? ['All Students'] : targetAudiences),
    [ownStudents, targetAudiences],
  );

  const loadAudience = () => {
    setAudienceFailed(false);
    getAnnouncementAudienceOptions().then(setAudienceOptions).catch(() => setAudienceFailed(true));
  };
  useEffect(loadAudience, []);

  // Live "who will get this" preview, refreshed as the audience changes.
  useEffect(() => {
    let cancelled = false;
    setRecipientProblem('');
    if (!sendTo.length) {
      setRecipientCount(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      getAnnouncementRecipientCount({
        target: sendTo[0],
        audiences: sendTo,
        targetProgrammes,
        targetIntakes,
        announcementId: editingId,
      })
        .then((count) => { if (!cancelled) setRecipientCount(count); })
        .catch((err) => {
          if (cancelled) return;
          setRecipientCount(null);
          setRecipientProblem(Object.values(fieldErrors(err))[0] ?? '');
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sendTo, targetProgrammes, targetIntakes, editingId]);

  // --- 5. Handlers ---
  const handleAudienceClick = (audience: AnnouncementItem['target']) => {
    const next = toggleAudience(targetAudiences, audience);
    setTargetAudiences(next);
    if (!next.includes('All Students')) {
      // Programme and intake targeting only applies to students.
      setTargetProgrammes([]);
      setTargetIntakes([]);
    }
  };

  const handlePriorityClick = (priority: 'Urgent' | 'Info' | 'General') => {
    setPriorityLevel(priority);
  };

  // Open the OS file picker (the hidden <input> below does the real work).
  const handleAttachFile = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (file) setAttachedFile(file);
    e.target.value = '';
  };

  const handleRemoveAttachment = () => {
    if (attachedFile) {
      setAttachedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setRemoveExistingAttachment(true);
  };

  // Show what was saved straight away, under the status it now has.
  const keepSaved = (saved: AnnouncementItem) => {
    setHistoryItems(current => (current.some(item => item.id === saved.id)
      ? current.map(item => (item.id === saved.id ? saved : item))
      : [saved, ...current]));
    if (!openId) setStatusView(saved.status);
  };

  // It went out while it was open here, so show it as it was sent.
  const alreadySent = (err: unknown, id: string | null) => {
    if (!(err instanceof ApiError) || err.status !== 409) return false;
    showProblem(err.message);
    if (editingId === id) {
      resetForm();
      setView('history');
    }
    loadAnnouncements();
    return true;
  };

  // Shared submit: creates a new announcement, or updates the draft being edited.
  // Publishing (status Active) makes the backend fan it out to the target audience.
  const submitAnnouncement = async (status: 'Active' | 'Draft') => {
    let publishAt: string | null;
    let expiresAt: string | null;
    try {
      publishAt = scheduleTime(publishAtInput);
      expiresAt = scheduleTime(expiresAtInput);
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Enter a valid Malaysia date and time.');
      return;
    }
    const problem = scheduleProblem(publishAt, expiresAt, status === 'Active');
    if (problem) {
      setScheduleError(problem);
      showProblem(problem);
      return;
    }
    setScheduleError(null);
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const forStudents = sendTo.includes('All Students');
      const payload = {
        title: headline.trim(),
        content: contentBody,
        target: sendTo[0],
        audiences: sendTo,
        priority: priorityLevel,
        status,
        attachment: attachedFile,
        removeAttachment: removeExistingAttachment,
        publishAt,
        expiresAt,
        targetProgrammes: forStudents ? targetProgrammes : [],
        targetIntakes: forStudents ? targetIntakes : [],
      };
      const saved = editingId
        ? await updateAnnouncement(editingId, payload)
        : await createAnnouncement(payload);
      const reach = saved.deliveredTo ?? 0;
      if (saved.status === 'Scheduled') {
        showToast(`Scheduled for ${formatScheduleMoment(saved.publishAt)}. It will be delivered then.`);
      } else if (status === 'Active') {
        showToast(`Announcement published and delivered to ${reach} recipient${reach === 1 ? '' : 's'}.`);
      } else {
        showToast(editingId ? 'Draft updated and saved.' : 'Announcement saved as a draft.');
      }
      keepSaved(saved);
      resetForm();
      setView('history');
    } catch (err) {
      if (alreadySent(err, editingId)) return;
      const fields = fieldErrors(err);
      setScheduleError(fields.publishAt ?? fields.expiresAt ?? null);
      showProblem(err instanceof Error ? err.message : 'The announcement could not be saved.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Load a draft or a scheduled announcement back into the form.
  const handleEditDraft = (draft: AnnouncementItem) => {
    setView('create');
    setEditingId(draft.id);
    setEditingStatus(draft.status);
    setHeadline(draft.title);
    setContentBody(draft.content ?? draft.summary ?? '');
    setTargetAudiences(audiencesOf(draft));
    setPriorityLevel(draft.priority);
    setPublishAtInput(toMalaysiaDateTimeLocalValue(draft.publishAt));
    setExpiresAtInput(toMalaysiaDateTimeLocalValue(draft.expiresAt));
    setMissing({});
    setTargetProgrammes(draft.targetProgrammes ?? []);
    setTargetIntakes(draft.targetIntakes ?? []);
    setScheduleError(null);
    setExistingAttachmentName(draft.attachmentName ?? null);
    setRemoveExistingAttachment(false);
    setAttachedFile(null);
    initialDraft.current = formSnapshot([
      draft.title,
      audiencesOf(draft),
      draft.priority,
      draft.content ?? draft.summary ?? '',
      toMalaysiaDateTimeLocalValue(draft.publishAt),
      toMalaysiaDateTimeLocalValue(draft.expiresAt),
      draft.targetProgrammes ?? [],
      draft.targetIntakes ?? [],
      false,
    ]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Publish a draft as it is, after saying how many people it reaches.
  const handlePublishDraft = async (draft: AnnouncementItem) => {
    const audiences = audiencesOf(draft);
    const count = await getAnnouncementRecipientCount({
      target: audiences[0],
      audiences,
      targetProgrammes: draft.targetProgrammes ?? [],
      targetIntakes: draft.targetIntakes ?? [],
      announcementId: draft.id,
    }).catch(() => null);
    setPendingPublish({ draft, count, schedule: isScheduledFor(toMalaysiaDateTimeLocalValue(draft.publishAt)) });
  };

  const publishDraft = async (draft: AnnouncementItem) => {
    try {
      const saved = await updateAnnouncement(draft.id, {
        title: draft.title,
        content: draft.content ?? draft.summary ?? '',
        target: draft.target,
        audiences: audiencesOf(draft),
        priority: draft.priority,
        status: 'Active',
        attachment: null,
      });
      const reach = saved.deliveredTo ?? 0;
      showToast(
        saved.status === 'Scheduled'
          ? `Draft scheduled for ${formatScheduleMoment(saved.publishAt)}. It will be delivered then.`
          : `Draft published and delivered to ${reach} recipient${reach === 1 ? '' : 's'}.`,
      );
      if (editingId === draft.id) resetForm();
      keepSaved(saved);
    } catch (err) {
      if (alreadySent(err, draft.id)) return;
      showProblem(err instanceof Error ? err.message : 'The draft could not be published.');
    }
  };

  // A date without its time would otherwise be ignored and the announcement sent straight away.
  const askForTime = () => {
    const missingIn = timeMissing(publishAtInput) ? 'publish' : timeMissing(expiresAtInput) ? 'expires' : null;
    if (!missingIn) return false;
    const problem = missingIn === 'publish' ? 'Choose the publish time.' : 'Choose the expiry time.';
    setScheduleError(problem);
    showProblem(problem);
    document.getElementById(`announcement-${missingIn}-at-time`)?.focus();
    return true;
  };

  const audienceMissing = () => {
    if (audienceOptions) return false;
    showProblem('The audience list is not loaded yet.');
    return true;
  };

  // Submit flow: Publish Now
  const handlePublishNow = (e: React.FormEvent) => {
    e.preventDefault();
    const empty = { title: !headline.trim(), content: !contentBody.trim() };
    if (empty.title || empty.content) {
      setMissing(empty);
      showProblem(empty.title && empty.content ? 'Enter the title and the message.' : empty.title ? 'Enter a title.' : 'Enter the message.');
      document.getElementById(empty.title ? 'announcement-headline' : 'announcement-content')?.focus();
      return;
    }
    if (audienceMissing()) return;
    if (!sendTo.length) {
      showProblem('Choose who it is for.');
      return;
    }
    if (askForTime()) return;
    setPendingPublish({ draft: null, count: recipientCount, schedule: willSchedule });
  };

  const confirmPublish = () => {
    const pending = pendingPublish;
    setPendingPublish(null);
    if (!pending) return;
    if (pending.draft) void publishDraft(pending.draft);
    else void submitAnnouncement('Active');
  };

  // Submit flow: Save Draft
  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!headline.trim()) {
      setMissing({ title: true });
      showProblem('Enter a title before saving the draft.');
      document.getElementById('announcement-headline')?.focus();
      return;
    }
    if (audienceMissing()) return;
    if (!sendTo.length) {
      showProblem('Choose who it is for.');
      return;
    }
    if (askForTime()) return;
    void submitAnnouncement('Draft');
  };

  const resetForm = () => {
    setHeadline('');
    setTargetAudiences([]);
    setPriorityLevel('Info');
    setContentBody('');
    setAttachedFile(null);
    setEditingId(null);
    setEditingStatus('Draft');
    setPublishAtInput('');
    setExpiresAtInput('');
    setMissing({});
    setScheduleError(null);
    setTargetProgrammes([]);
    setTargetIntakes([]);
    setExistingAttachmentName(null);
    setRemoveExistingAttachment(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    initialDraft.current = EMPTY_FORM;
  };

  const formDirty =
    !!attachedFile ||
    formSnapshot([
      headline,
      targetAudiences,
      priorityLevel,
      contentBody,
      publishAtInput,
      expiresAtInput,
      targetProgrammes,
      targetIntakes,
      removeExistingAttachment,
    ]) !== initialDraft.current;

  // Deleting is permanent and also removes every recipient's copy, so it is
  // always confirmed first.
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const { id, title } = pendingDelete;
    setDeleting(true);
    try {
      await deleteAnnouncement(id);
      if (openId === id) {
        removedId.current = id;
        navigate(APP_ROUTES.announcements, { replace: true });
      }
      setHistoryItems(prev => prev.filter(item => item.id !== id));
      if (editingId === id) resetForm();
      showToast(`Removed announcement: "${title}"`);
    } catch (err) {
      showProblem(err instanceof Error ? err.message : 'The announcement could not be removed.');
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  // The main button follows the publish time: a future time schedules instead.
  const willSchedule = timeMissing(publishAtInput) || isScheduledFor(publishAtInput);
  const publishLabel = !editingId
    ? (willSchedule ? 'Schedule' : 'Publish Now')
    : editingStatus === 'Scheduled'
      ? (willSchedule ? 'Save Schedule' : 'Publish Now')
      : (willSchedule ? 'Schedule Draft' : 'Publish Draft');

  // Drafts also keep their own section under the composer.
  const drafts = historyItems.filter(item => item.status === 'Draft');

  const openItem = openId ? historyItems.find(item => item.id === openId) ?? null : null;
  const removedId = useRef<string | null>(null);
  const missingItem = Boolean(openId) && !openItem && !loading && !error && removedId.current !== openId;
  const backToList = () => navigate(APP_ROUTES.announcements);

  useEffect(() => {
    if (!missingItem) return;
    showProblem('This announcement could not be found.');
    navigate(APP_ROUTES.announcements, { replace: true });
  }, [missingItem, navigate]);

  const downloadAttachment = async (item: AnnouncementItem) => {
    try {
      await downloadAnnouncementAttachment(item.id, item.attachmentName ?? '');
    } catch (err) {
      showProblem(err instanceof Error ? err.message : 'The attachment could not be downloaded.');
    }
  };

  const openComposer = () => {
    resetForm();
    setView('create');
  };

  return (
    <div id="announcement-module" className="text-left font-sans text-brand-navy text-xs pb-16 animate-fade-in">

      <PortalToast message={toast?.message ?? null} tone={toast?.tone ?? 'success'} durationMs={toastDuration(toast?.tone)} onClose={() => setToast(null)} />

      {view === 'create' ? (
      /* ==================== CREATE ANNOUNCEMENT VIEW ==================== */
      <RecordPage
        title={
            editingId
              ? editingStatus === 'Scheduled' ? 'Edit Scheduled Announcement' : 'Edit Draft Announcement'
              : 'New Announcement'
          }
        subtitle={
            editingId
              ? editingStatus === 'Scheduled'
                ? 'It publishes at the time below. Clear the time to publish it now.'
                : 'Update the draft below, then save it or publish it.'
              : ''
          }
        backLabel={openId ? 'Back to Announcement' : 'Back to Announcements'}
        onBack={() => { resetForm(); setView('history'); }}
        pageKey="announcement-form"
        dirty={formDirty}
        busy={submitting}
      >
      <fieldset disabled={submitting} className="space-y-8">

        {/* Draft form. Enter must not trigger a native submit, which reloaded
            the page and lost the draft; the buttons below do the saving. */}
        <form
          onSubmit={(e) => e.preventDefault()}
          className="bg-white border border-slate-200/80 rounded-2xl p-6 md:p-8 space-y-5 text-left shadow-3xs"
        >

            {/* Field A: Headline */}
            <div className="space-y-1.5">
              <label htmlFor="announcement-headline" className="form-label block">
                Title
              </label>
              <input
                id="announcement-headline" 
                type="text"
                value={headline}
                onChange={(e) => { setHeadline(e.target.value); setMissing(current => ({ ...current, title: false })); }}
                aria-invalid={missing.title || undefined}
                aria-describedby={missing.title ? 'announcement-headline-error' : undefined}
                className={`form-control form-control-md ${missing.title ? 'border-rose-500 ring-1 ring-rose-200' : ''}`}
              />
              {missing.title && <p id="announcement-headline-error" className="text-[11px] font-semibold text-rose-600">Required</p>}
            </div>

            {/* Field B: Target Audience Chips Row */}
            {!audienceOptions ? (
              audienceFailed
                ? <ErrorState compact title="Audience" message="Could not load who you can send to." onRetry={loadAudience} />
                : <LoadingState message="Loading the audience..." className="py-6" />
            ) : ownStudents ? (
            <div className="space-y-1.5">
              <span className="form-label block">Send to</span>
              <p className="text-[13px] font-bold text-brand-navy">
                {scope === 'supervisees'
                  ? `The ${audienceOptions?.students ?? 0} ${audienceOptions?.students === 1 ? 'student' : 'students'} you supervise`
                  : `Students in ${(audienceOptions?.programmes ?? []).map(programmeName).join(', ')}`}
              </p>
            </div>
            ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span id="announcement-audience-label" className="form-label block">
                  Audience
                </span>
                <span className="text-[12px] text-slate-500 font-semibold">Choose one or more.</span>
              </div>
              <div role="group" aria-labelledby="announcement-audience-label" className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-5 gap-3">
                {AUDIENCE_CHOICES.map(({ value, label, icon: Icon }) => {
                  const on = targetAudiences.includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => handleAudienceClick(value)}
                      className={`relative border rounded-xl p-3 flex flex-col items-center justify-center space-y-1.5 transition-all text-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy/30 ${
                        value === 'All' ? 'col-span-2 sm:col-span-4 xl:col-span-1' : ''
                      } ${on ? 'border-brand-navy bg-slate-50 ring-1 ring-brand-navy' : 'border-slate-200 hover:bg-slate-50'}`}
                    >
                      {on && (
                        <span aria-hidden="true" className="absolute top-2 right-2 w-4 h-4 rounded-full bg-brand-navy text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
                        </span>
                      )}
                      <Icon aria-hidden="true" className={`w-4 h-4 ${on ? 'text-brand-navy' : 'text-slate-400'}`} />
                      <span className={`text-[9px] uppercase font-black tracking-widest ${on ? 'text-brand-navy' : 'text-slate-500'}`}>
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}

            {/* Field B2: Registry targeting, for the students in the audience only */}
            {audienceOptions && sendTo.includes('All Students') && scope !== 'supervisees' && (
              <div className="space-y-3 bg-slate-50/70 border border-slate-100 rounded-xl p-4">
                <p className="text-[12px] font-extrabold text-brand-navy">Which students?</p>
                {(scope === 'office' || (audienceOptions?.programmes.length ?? 0) > 1) && (
                <ChipToggleGroup
                  label="Programmes"
                  options={audienceOptions?.programmes ?? []}
                  selected={targetProgrammes}
                  onToggle={(value) => setTargetProgrammes((current) => toggled(current, value))}
                  emptyText="Programme list unavailable."
                  labelFor={programmeName}
                />
                )}
                <ChipToggleGroup
                  label="Intakes"
                  options={audienceOptions?.intakes ?? []}
                  selected={targetIntakes}
                  onToggle={(value) => setTargetIntakes((current) => toggled(current, value))}
                  emptyText="No intakes are recorded in the registry yet."
                />
                <p className="text-[10px] text-slate-400 font-semibold">
                  Leave empty for all students.
                </p>
              </div>
            )}

            {/* Field C: Priority Selector boxes */}
            <div className="space-y-2">
              <label className="form-label block">
                Priority
              </label>
              <div className="grid grid-cols-3 gap-3">
                {/* Urgent */}
                <button
                  type="button"
                  aria-pressed={priorityLevel === 'Urgent'}
                  onClick={() => handlePriorityClick('Urgent')}
                  className={`border rounded-xl p-3 flex flex-col items-center justify-center space-y-1.5 transition-all text-center cursor-pointer ${
                    priorityLevel === 'Urgent'
                      ? 'border-red-400 bg-red-50/50 ring-1 ring-red-500'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <AlertTriangle className={`w-4 h-4 ${priorityLevel === 'Urgent' ? 'text-red-500' : 'text-slate-400'}`} />
                  <span className={`text-[9px] uppercase font-black tracking-widest ${priorityLevel === 'Urgent' ? 'text-red-700' : 'text-slate-500'}`}>
                    Urgent
                  </span>
                </button>

                {/* Info */}
                <button
                  type="button"
                  aria-pressed={priorityLevel === 'Info'}
                  onClick={() => handlePriorityClick('Info')}
                  className={`border rounded-xl p-3 flex flex-col items-center justify-center space-y-1.5 transition-all text-center cursor-pointer ${
                    priorityLevel === 'Info'
                      ? 'border-blue-400 bg-blue-50/50 ring-1 ring-blue-500'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Info className={`w-4 h-4 ${priorityLevel === 'Info' ? 'text-blue-500' : 'text-slate-400'}`} />
                  <span className={`text-[9px] uppercase font-black tracking-widest ${priorityLevel === 'Info' ? 'text-blue-700' : 'text-slate-500'}`}>
                    Info
                  </span>
                </button>

                {/* General */}
                <button
                  type="button"
                  aria-pressed={priorityLevel === 'General'}
                  onClick={() => handlePriorityClick('General')}
                  className={`border rounded-xl p-3 flex flex-col items-center justify-center space-y-1.5 transition-all text-center cursor-pointer ${
                    priorityLevel === 'General'
                      ? 'border-slate-450 bg-slate-100 ring-1 ring-slate-800'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Minus className={`w-4 h-4 ${priorityLevel === 'General' ? 'text-slate-700' : 'text-slate-400'}`} />
                  <span className={`text-[9px] uppercase font-black tracking-widest ${priorityLevel === 'General' ? 'text-slate-800' : 'text-slate-500'}`}>
                    General
                  </span>
                </button>
              </div>
            </div>

            {/* Field D: Content Body Textarea with dynamic attach button */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="announcement-content" className="form-label block">
                  Message
                </label>
                <button
                  type="button"
                  onClick={handleAttachFile}
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-blue-600 transition text-[11px] font-extrabold uppercase tracking-wider"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach File</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileSelected}
                  className="hidden"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.txt"
                />
              </div>

              <div className="space-y-2">
                <textarea
                  id="announcement-content"
                  rows={6}
                  value={contentBody}
                  onChange={(e) => { setContentBody(e.target.value); setMissing(current => ({ ...current, content: false })); }}
                  aria-invalid={missing.content || undefined}
                  aria-describedby={missing.content ? 'announcement-content-error' : undefined}
                  className={`form-control form-control-md resize-none ${missing.content ? 'border-rose-500 ring-1 ring-rose-200' : ''}`}
                />
                {missing.content && <p id="announcement-content-error" className="text-[11px] font-semibold text-rose-600">Required</p>}

                {/* Below the message, not over it, so it never hides text. */}
                {(attachedFile || existingAttachmentName) && (
                  <div className="bg-white border border-slate-200 rounded-lg p-2 flex items-center justify-between gap-2 text-[10px] shadow-2xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className={`font-bold truncate max-w-[200px] ${removeExistingAttachment && !attachedFile ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                        {attachedFile ? attachedFile.name : existingAttachmentName}
                      </span>
                      {!attachedFile && existingAttachmentName && (
                        <span className="text-slate-400 font-semibold italic">
                          {removeExistingAttachment ? '(will be removed when saved)' : '(current; upload a file to replace it)'}
                        </span>
                      )}
                    </div>
                    {!(removeExistingAttachment && !attachedFile) && (
                      <button
                        type="button"
                        aria-label="Remove attachment"
                        onClick={handleRemoveAttachment}
                        className="text-slate-400 hover:text-red-500 p-0.5 rounded transition"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Field E: Schedule (Malaysia time) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="announcement-publish-at" className="form-label block">
                  Publish at (optional)
                </label>
                <DateTimeField
                  id="announcement-publish-at"
                  label="Publish at"
                  partial
                  value={publishAtInput}
                  min={todayInMalaysia()}
                  clearable
                  invalid={Boolean(scheduleError) && (timeMissing(publishAtInput) || !timeMissing(expiresAtInput))}
                  onChange={(value) => { setPublishAtInput(value); setScheduleError(null); }}
                />
                <p className="text-[12px] text-slate-500 font-semibold">Leave empty to publish now.</p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="announcement-expires-at" className="form-label block">
                  Expires at (optional)
                </label>
                <DateTimeField
                  id="announcement-expires-at"
                  label="Expires at"
                  partial
                  value={expiresAtInput}
                  min={todayInMalaysia()}
                  clearable
                  invalid={Boolean(scheduleError) && (timeMissing(expiresAtInput) || !timeMissing(publishAtInput))}
                  onChange={(value) => { setExpiresAtInput(value); setScheduleError(null); }}
                />
                <p className="text-[12px] text-slate-500 font-semibold">Leave empty if it does not expire.</p>
              </div>
              {scheduleError && (
                <p role="alert" className="md:col-span-2 text-[11px] font-semibold text-rose-600">{scheduleError}</p>
              )}
            </div>

            {/* Action Buttons Row */}
            <div className="pt-6 border-t border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <p className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {!sendTo.length
                  ? 'Choose who it is for.'
                  : recipientCount === null
                  ? recipientProblem || 'Recipient count unavailable.'
                  : `${willSchedule ? 'Would reach' : 'Reaches'} ${recipientCount} ${recipientCount === 1 ? 'person' : 'people'} right now.`}
              </p>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                {(!editingId || editingStatus === 'Draft') && (
                  <PortalButton
                    type="button"
                    onClick={handleSaveDraft}
                    variant="secondary"
                    size="md"
                    disabled={submitting}
                  >
                    {editingId ? 'Update Draft' : 'Save Draft'}
                  </PortalButton>
                )}

                <PortalButton
                  type="button"
                  onClick={handlePublishNow}
                  variant="primary"
                  size="md"
                  icon={willSchedule ? CalendarClock : Send}
                  disabled={submitting}
                >
                  {submitting ? 'Saving…' : publishLabel}
                </PortalButton>
              </div>
            </div>

        </form>

        {loading && <LoadingState message="Loading your announcements…" />}
        {!loading && error && <ErrorState message={error} onRetry={loadAnnouncements} />}

        {/* ==================== SAVED DRAFTS (below the form, not in history) ==================== */}
        {!openId && drafts.length > 0 && (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-6 md:p-8 space-y-4 text-left shadow-3xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="section-label">Saved drafts</h3>
              </div>
              <StatusBadge tone="warning" className="rounded-lg px-2.5 py-1 text-[9px] shrink-0">
                {drafts.length} draft{drafts.length === 1 ? '' : 's'}
              </StatusBadge>
            </div>

            <div className="divide-y divide-slate-100">
              {drafts.map((draft) => (
                <div
                  key={draft.id}
                  className={`py-3.5 flex flex-col md:flex-row md:items-start md:justify-between gap-3 ${
                    editingId === draft.id ? 'bg-blue-50/40 -mx-2 px-2 rounded-lg' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-800 text-[12px] leading-snug">
                        {draft.title || 'Untitled draft'}
                      </span>
                      <StatusBadge tone={getStatusBadgeTone(draft.priority)} className="rounded-md px-1.5 py-0.5 text-[8px]">
                        {draft.priority}
                      </StatusBadge>
                      <StatusBadge tone="neutral" className="rounded-md px-1.5 py-0.5 text-[8px]">
                        {audiencesOf(draft).map((target) => AUDIENCE_LABEL[target] ?? target).join(', ')}
                      </StatusBadge>
                      {editingId === draft.id && (
                        <StatusBadge tone="info" className="rounded-md px-1.5 py-0.5 text-[8px]">
                          Editing
                        </StatusBadge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 font-semibold leading-relaxed line-clamp-2">
                      {draft.summary || 'No content yet.'}
                    </p>
                    <p className="text-[10px] text-slate-400 font-bold">By {draft.createdBy || 'Postgraduate Office'}</p>
                    {draft.attachmentName && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-bold">
                        <Paperclip className="w-3 h-3" />
                        {draft.attachmentName}
                      </span>
                    )}
                  </div>

                  {draft.canManage !== false && editingId !== draft.id && (
                  <div className="flex items-center gap-2 shrink-0">
                    <PortalButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={Pencil}
                      onClick={() => (formDirty ? setPendingEdit(draft) : handleEditDraft(draft))}
                    >
                      Edit
                    </PortalButton>
                    <PortalButton
                      type="button"
                      variant="primary"
                      size="sm"
                      icon={Send}
                      onClick={() => handlePublishDraft(draft)}
                    >
                      Publish
                    </PortalButton>
                    <PortalButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      icon={Trash2}
                      onClick={() => setPendingDelete(draft)}
                      className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      Delete
                    </PortalButton>
                  </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

      </fieldset>
      </RecordPage>
      ) : openItem ? (
        <AnnouncementPage
          key={openItem.id}
          item={openItem}
          onBack={backToList}
          onEdit={() => handleEditDraft(openItem)}
          onPublish={() => void handlePublishDraft(openItem)}
          onRemove={() => setPendingDelete(openItem)}
          onDownload={() => downloadAttachment(openItem)}
        />
      ) : openId ? (
        <AnnouncementLoading error={error} onRetry={loadAnnouncements} onBack={backToList} />
      ) : (
        <AnnouncementList
          items={historyItems}
          loading={loading}
          error={error}
          view={statusView}
          onView={setStatusView}
          onRetry={loadAnnouncements}
          onOpen={(item) => navigate(routeForAnnouncement(item.id))}
          onCreate={openComposer}
        />
      )}

      <PortalConfirmModal
        isOpen={pendingDelete !== null}
        title="Remove this announcement?"
        message={
          pendingDelete
            ? `"${pendingDelete.title}" will be deleted permanently${
                pendingDelete.status === 'Active' ? ' and removed from every recipient\'s notifications' : ''
              }.`
            : ''
        }
        confirmLabel="Remove"
        tone="danger"
        isLoading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <PortalConfirmModal
        isOpen={pendingEdit !== null}
        title="Discard unsaved changes?"
        message="Your changes have not been saved. Open this draft and discard them?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          if (pendingEdit) handleEditDraft(pendingEdit);
          setPendingEdit(null);
        }}
        onCancel={() => setPendingEdit(null)}
      />

      <PortalConfirmModal
        isOpen={pendingPublish !== null}
        title={
          pendingPublish?.count == null
            ? (pendingPublish?.schedule ? 'Schedule this announcement?' : 'Send this announcement now?')
            : `${pendingPublish.schedule ? 'Schedule for' : 'Send to'} ${pendingPublish.count} ${pendingPublish.count === 1 ? 'person' : 'people'}?`
        }
        message={`"${pendingPublish?.draft?.title ?? headline.trim()}"${pendingPublish?.schedule ? '' : ' cannot be edited after it is sent.'}`}
        confirmLabel={pendingPublish?.schedule ? 'Schedule' : 'Send'}
        tone="info"
        icon={pendingPublish?.schedule ? CalendarClock : Send}
        onConfirm={confirmPublish}
        onCancel={() => setPendingPublish(null)}
      />

    </div>
  );
};
