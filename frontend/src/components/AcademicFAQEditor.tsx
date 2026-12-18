/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { BookOpen, Download, FileText, FlaskConical, MessageCircleQuestion, Plus, Settings2, Sparkles } from 'lucide-react';
import type {
  FaqCategorySummary,
  FaqChatbotSettings,
  FaqEntryList,
  FaqEntrySummary,
  FaqQuestionGroup,
  FaqQuestionStats,
  FaqSearchStatus,
  FaqStatus,
  FaqTryCandidate,
} from '../types';
import {
  downloadFaqReviewList,
  getFaqCategories,
  getFaqEntries,
  getFaqQuestionStats,
  getFaqQuestions,
  getFaqSearchStatus,
  getFaqSettings,
  getPublishedFaqQuestions,
  reviewFaqQuestions,
  saveFaqSettings,
  tryFaqQuestion,
} from '../services/faqApi';
import { APP_ROUTES, routeForFaqEntry } from '../constants/routes';
import { entryHint, groupLine, percent } from '../utils/faqOffice';
import { historyTime, shortDocumentDate } from '../utils/documentDisplay';
import { PageHeader, PortalButton, PortalToast } from './PortalPrimitives';
import { SelectMenu, type SelectMenuOption } from './SelectMenu';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { useListState } from './ListState';
import { OfficeToolViews } from './OfficeToolPrimitives';
import { AppointmentSection } from './AppointmentPrimitives';
import { ToggleSwitch } from './ToggleSwitch';
import { ListChips, ListSearch, ListToolbar, ListToolbarRow } from './ListToolbar';
import { WORKSPACE_PAGE_SIZE, WorkspacePagination, WorkspaceSectionHeader, workspacePageSize } from './RequestWorkspacePrimitives';
import { ContactBox } from './FaqChatParts';
import { FaqText } from './FaqText';
import { FaqEntryPage } from './FaqEntryPage';
import { FaqDocumentsTab } from './FaqDocumentsTab';
import { FaqTestChat } from './FaqTestChat';
import { toastDuration } from '../utils/toastDuration';

type Tab = 'entries' | 'questions' | 'documents' | 'settings';
const TAB_ROUTES: Record<Tab, string> = {
  entries: APP_ROUTES.faq,
  questions: APP_ROUTES.faqQuestions,
  documents: APP_ROUTES.faqDocuments,
  settings: APP_ROUTES.faqSettings,
};
const VIEWS: readonly FaqStatus[] = ['PUBLISHED', 'NEEDS_CHECKING', 'DRAFT', 'ARCHIVED'];
const VIEW_LABEL: Record<FaqStatus, string> = { PUBLISHED: 'Published', NEEDS_CHECKING: 'To check', DRAFT: 'Drafts', ARCHIVED: 'Archived' };
const VIEW_HEADING: Record<FaqStatus, { title: string; empty: string }> = {
  PUBLISHED: { title: 'Published answers', empty: 'No published answers yet.' },
  NEEDS_CHECKING: { title: 'Imported answers to check', empty: 'Nothing left to check.' },
  DRAFT: { title: 'Drafts', empty: 'No drafts.' },
  ARCHIVED: { title: 'Archived', empty: 'Nothing archived.' },
};

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

const AnswersTab: React.FC<{ view: FaqStatus; onView: (view: FaqStatus) => void; counts: Record<FaqStatus, number> | null; stats: FaqQuestionStats | null }> = ({ view, onView, counts, stats }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useListState('FaqEntries', 'search', '');
  const [category, setCategory] = useListState('FaqEntries', 'category', '');
  const [page, setPage] = useListState('FaqEntries', 'page', 1);
  const [pageSize, setPageSize] = useListState('FaqEntries', 'pageSize', WORKSPACE_PAGE_SIZE);
  const [data, setData] = useState<FaqEntryList | null>(null);
  const [categories, setCategories] = useState<FaqCategorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'danger' } | null>(
    typeof location.state?.message === 'string' ? { message: location.state.message, tone: 'success' } : null,
  );
  const latest = useRef(0);

  useEffect(() => {
    getFaqCategories()
      .then(setCategories)
      .catch(err => setToast({ message: errorText(err, 'Could not load the topics.'), tone: 'danger' }));
  }, []);

  useEffect(() => {
    if (location.state?.message) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const load = useCallback(() => {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    getFaqEntries({ search, category, status: view, page, pageSize })
      .then(result => {
        if (id !== latest.current) return;
        const lastPage = Math.max(1, Math.ceil(result.count / result.pageSize));
        if (page > lastPage) setPage(lastPage);
        else setData(result);
      })
      .catch(err => id === latest.current && setError(errorText(err, 'Could not load the answers.')))
      .finally(() => id === latest.current && setLoading(false));
  }, [search, category, view, page, pageSize, setPage]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const rows = data?.results ?? [];
  const pageCount = data ? Math.max(1, Math.ceil(data.count / data.pageSize)) : 1;
  const filtered = Boolean(search.trim() || category);
  const heading = VIEW_HEADING[view];
  const categoryOptions: SelectMenuOption<string>[] = [{ value: '', label: 'All topics', triggerLabel: 'All' }, ...categories.map(item => ({ value: item.id, label: item.name }))];

  const download = async () => {
    try {
      await downloadFaqReviewList();
    } catch (err) {
      setToast({ message: errorText(err, 'Could not download the review list.'), tone: 'danger' });
    }
  };

  const open = (entry: FaqEntrySummary) => navigate(routeForFaqEntry(entry.id));
  const usage = (entry: FaqEntrySummary) =>
    entry.status !== 'PUBLISHED'
      ? 'Not published'
      : entry.notHelpfulThisMonth > 0
        ? `${entry.askedThisMonth} · ${entry.notHelpfulThisMonth} didn't help`
        : String(entry.askedThisMonth);

  return (
    <section aria-label="Answers" className="app-card readable-list space-y-4 p-4 sm:p-5">
      <ListToolbar>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <ListChips<FaqStatus>
            label="Show answers by status"
            options={VIEWS.map(value => ({ value, label: VIEW_LABEL[value], count: counts ? counts[value] : null }))}
            value={view}
            onChange={value => {
              onView(value);
              setPage(1);
            }}
          />
          {stats && (
            <p className="text-[13px] text-slate-600">
              This month: {stats.thisMonth} question{stats.thisMonth === 1 ? '' : 's'}, {percent(stats.answeredPercent)} answered, {percent(stats.helpfulPercent)} marked helpful
            </p>
          )}
        </div>
        <ListToolbarRow>
          <ListSearch
            label="Search answers"
            placeholder="Search question, answer or another way of asking"
            value={search}
            onChange={value => {
              setSearch(value);
              setPage(1);
            }}
          />
          <SelectMenu<string>
            variant="filter"
            prefix="Topic"
            aria-label="Filter by topic"
            value={category}
            options={categoryOptions}
            onChange={value => {
              setCategory(value);
              setPage(1);
            }}
          />
          {view === 'NEEDS_CHECKING' && rows.length > 0 && <PortalButton icon={Download} onClick={() => void download()}>Download the review list</PortalButton>}
        </ListToolbarRow>
      </ListToolbar>

      {loading && !data ? (
        <LoadingState message="Loading answers..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : rows.length === 0 ? (
        <EmptyState title={filtered ? 'No answers match this search.' : heading.empty} />
      ) : (
        <>
          <table aria-label={heading.title} className="data-table block table-fixed lg:table">
            <colgroup className="hidden lg:table-column-group">
              {[44, 20, 12, 13, 11].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}
            </colgroup>
            <thead className="hidden lg:table-header-group">
              <tr className="data-thead bg-slate-50">
                {['Question', 'Topic', 'Asked this month', 'Updated', 'Action'].map(column => <th key={column} scope="col" className="data-th">{column}</th>)}
              </tr>
            </thead>
            <tbody className="block space-y-3 lg:table-row-group lg:space-y-0">
              {rows.map(entry => (
                <tr key={entry.id} className="data-row grid grid-cols-2 rounded-xl border border-slate-200 py-2 lg:table-row lg:rounded-none lg:border-x-0 lg:border-t-0 lg:py-0">
                  <td className="data-td-strong col-span-2 block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                    <button type="button" onClick={() => open(entry)} className="block text-left text-[13px] font-bold text-brand-navy hover:underline [overflow-wrap:anywhere] cursor-pointer">
                      {entry.question || '(No question yet)'}
                    </button>
                    {entryHint(entry) ? (
                      <span className="mt-0.5 block text-[12px] font-normal text-slate-500">{entryHint(entry)}</span>
                    ) : entry.altCount > 0 ? (
                      <span className="mt-0.5 block text-[12px] font-normal text-slate-500">Also matches {entry.altCount} other wording{entry.altCount === 1 ? '' : 's'}</span>
                    ) : null}
                  </td>
                  <td className="data-td col-span-2 block min-w-0 px-3 py-2 align-middle lg:col-span-1 lg:table-cell lg:px-5 lg:py-4">
                    <span className="card-label mb-1 block lg:hidden">Topic</span>
                    <span className="text-[13px]">{entry.category.name}</span>
                  </td>
                  <td className="data-td block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                    <span className="card-label mb-1 block lg:hidden">Asked this month</span>
                    <span className={`text-[13px] tabular-nums ${entry.status === 'PUBLISHED' ? 'font-bold text-brand-navy' : 'text-slate-400'}`}>{usage(entry)}</span>
                  </td>
                  <td className="data-td block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                    <span className="card-label mb-1 block lg:hidden">Updated</span>
                    <span className="whitespace-nowrap text-[13px] text-slate-600">{entry.imported && entry.status === 'NEEDS_CHECKING' ? 'Imported' : shortDocumentDate(entry.updatedAt)}</span>
                  </td>
                  <td className="data-td col-span-2 block min-w-0 px-3 py-2 align-middle lg:table-cell lg:px-5 lg:py-4">
                    <PortalButton size="sm" variant={entry.status === 'NEEDS_CHECKING' ? 'primary' : 'secondary'} className="whitespace-nowrap" aria-label={`${entry.status === 'NEEDS_CHECKING' ? 'Check' : 'Edit'} ${entry.question}`} onClick={() => open(entry)}>
                      {entry.status === 'NEEDS_CHECKING' ? 'Check' : 'Edit'}
                    </PortalButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <WorkspacePagination
            showButtons
            page={Math.min(page, pageCount)}
            pageCount={pageCount}
            total={data?.count ?? 0}
            noun="answers"
            onPage={setPage}
            pageSize={pageSize}
            onPageSize={size => {
              setPageSize(workspacePageSize(size));
              setPage(1);
            }}
          />
        </>
      )}
      <PortalToast message={toast?.message ?? null} tone={toast?.tone ?? 'success'} durationMs={toastDuration(toast?.tone)} onClose={() => setToast(null)} />
    </section>
  );
};

const AddToAnswer: React.FC<{ group: FaqQuestionGroup; onDone: (message: string) => void; onCancel: () => void }> = ({ group, onDone, onCancel }) => {
  const name = useId();
  const [candidates, setCandidates] = useState<FaqTryCandidate[] | null>(null);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{ id: string; question: string }[]>([]);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    tryFaqQuestion(group.text)
      .then(reply => {
        setCandidates(reply.candidates);
        setChosen(group.lastEntry?.id ?? reply.candidates[0]?.id ?? '');
      })
      .catch(err => {
        setCandidates([]);
        setProblem(errorText(err, 'Could not find the closest answers. Search for one instead.'));
      });
  }, [group]);

  useEffect(() => {
    if (!search.trim()) return setFound([]);
    let live = true;
    const timer = setTimeout(() => {
      setProblem(null);
      getFaqEntries({ search, category: '', status: '', page: 1 })
        .then(result => { if (live) setFound(result.results.slice(0, 6).map(entry => ({ id: entry.id, question: entry.question }))); })
        .catch(err => {
          if (!live) return;
          setFound([]);
          setProblem(errorText(err, 'Could not search the answers.'));
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search]);

  const options = [...(group.lastEntry ? [group.lastEntry] : []), ...(candidates ?? []), ...found].filter(
    (option, index, all) => option.question && all.findIndex(other => other.id === option.id) === index,
  );

  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await reviewFaqQuestions({ ids: group.ids, action: 'add', entryId: chosen, text: group.text });
      onDone(`Added "${group.text}" to the answer. The chatbot now matches it.`);
    } catch (err) {
      setProblem(errorText(err, 'Could not add it.'));
      setBusy(false);
    }
  };

  return (
    <fieldset className="space-y-3 rounded-xl bg-slate-50 p-4">
      <legend className="sr-only">Which answer covers it?</legend>
      <p className="text-[13px] font-bold text-slate-800">Which answer covers it?</p>
      {candidates === null ? (
        <p className="text-[13px] text-slate-500">Finding the closest answers...</p>
      ) : (
        <div className="space-y-1">
          {options.map(option => (
            <label key={option.id} className="flex cursor-pointer items-start gap-3 rounded-lg py-1.5 text-[13px] text-slate-800">
              <input type="radio" name={name} className="mt-0.5 h-4 w-4 shrink-0 accent-[#0c1424]" checked={chosen === option.id} onChange={() => setChosen(option.id)} />
              {option.question}
            </label>
          ))}
        </div>
      )}
      <input type="search" className="form-control form-control-sm" placeholder="Search for another answer" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search for another answer" />
      {problem && <p role="alert" className="text-[12px] font-semibold text-rose-700">{problem}</p>}
      <span className="flex flex-wrap gap-2">
        <PortalButton size="sm" variant="primary" isLoading={busy} disabled={!chosen} onClick={() => void add()}>Add to this answer</PortalButton>
        <PortalButton size="sm" variant="ghost" onClick={onCancel}>Cancel</PortalButton>
      </span>
    </fieldset>
  );
};

const QuestionsTab: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const navigate = useNavigate();
  const [groups, setGroups] = useState<FaqQuestionGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'danger' } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(WORKSPACE_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil((groups?.length ?? 0) / pageSize));
  const currentPage = Math.min(page, pageCount);

  const load = useCallback(() => {
    setError(null);
    getFaqQuestions()
      .then(result => setGroups(result.groups))
      .catch(err => setError(errorText(err, 'Could not load the questions.')));
  }, []);

  useEffect(load, [load]);

  const settled = (message: string) => {
    setAdding(null);
    setToast({ message, tone: 'success' });
    load();
    onChanged();
  };

  const dismiss = async (group: FaqQuestionGroup) => {
    setBusy(group.key);
    try {
      await reviewFaqQuestions({ ids: group.ids, action: 'dismiss' });
      settled('Dismissed. It is removed from this list.');
    } catch (err) {
      setToast({ message: errorText(err, 'Could not dismiss it.'), tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Student questions" className="app-card appointment-workspace-card">
      <WorkspaceSectionHeader
        title="Questions the chatbot couldn't answer"
        description="Questions with no answer, or marked as not helpful."
      />
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !groups ? (
        <LoadingState message="Loading student questions..." />
      ) : groups.length === 0 ? (
        <EmptyState title="No questions to review." description="New questions the chatbot can't answer will appear here." />
      ) : (
        <>
        <ul className="space-y-3">
          {groups.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(group => (
            <li key={group.key} className="space-y-3 rounded-2xl border border-slate-200 p-5">
              <div className="space-y-1">
                <p className="text-[15px] font-bold text-brand-navy [overflow-wrap:anywhere]">"{group.text}"</p>
                <p className="text-[12px] text-slate-500">
                  {groupLine(group, historyTime(group.lastAsked))}
                  {group.notHelpful > 0 && <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">Didn't help</span>}
                </p>
                {group.lastAiAnswer && (
                  <div className="rounded-xl bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600 [overflow-wrap:anywhere]">
                    <p className="font-bold text-slate-700">The AI replied:</p>
                    <FaqText text={group.lastAiAnswer} />
                  </div>
                )}
              </div>
              {adding === group.key ? (
                <AddToAnswer group={group} onDone={settled} onCancel={() => setAdding(null)} />
              ) : (
                <div className="flex flex-wrap gap-2">
                  <PortalButton size="sm" variant="primary" onClick={() => navigate(APP_ROUTES.faqEntryNew, { state: { question: group.text, fromQuestions: group.ids } })}>Write an answer</PortalButton>
                  <PortalButton size="sm" onClick={() => setAdding(group.key)}>Add to an existing answer</PortalButton>
                  <PortalButton size="sm" variant="ghost" isLoading={busy === group.key} onClick={() => void dismiss(group)}>Dismiss</PortalButton>
                </div>
              )}
            </li>
          ))}
        </ul>
        <WorkspacePagination
          showButtons
          page={currentPage}
          pageCount={pageCount}
          total={groups.length}
          noun="questions"
          onPage={setPage}
          pageSize={pageSize}
          onPageSize={size => {
            setPageSize(workspacePageSize(size));
            setPage(1);
          }}
        />
        </>
      )}
      <PortalToast message={toast?.message ?? null} tone={toast?.tone ?? 'success'} durationMs={toastDuration(toast?.tone)} onClose={() => setToast(null)} />
    </section>
  );
};

const NO_QUESTION = '';

const SettingsTab: React.FC = () => {
  const ids = useId();
  const contactBox = useRef<HTMLTextAreaElement>(null);
  const [settings, setSettings] = useState<FaqChatbotSettings | null>(null);
  const [live, setLive] = useState<string[]>([]);
  const [contact, setContact] = useState('');
  const [common, setCommon] = useState<string[]>(['', '', '', '']);
  const [aiOn, setAiOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'danger' } | null>(null);

  const fill = (found: FaqChatbotSettings) => {
    setSettings(found);
    setContact(found.contactText);
    setCommon([0, 1, 2, 3].map(index => found.commonQuestions[index] ?? ''));
    setAiOn(found.aiEnabled);
  };

  const load = useCallback(() => {
    setError(null);
    Promise.all([getFaqSettings(), getPublishedFaqQuestions()])
      .then(([found, questions]) => {
        setLive(questions);
        fill(found);
      })
      .catch(err => setError(errorText(err, 'Could not load the settings.')));
  }, []);

  useEffect(load, [load]);

  useLayoutEffect(() => {
    const element = contactBox.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [contact, settings]);

  const save = async () => {
    setBusy(true);
    try {
      fill(await saveFaqSettings({ contactText: contact, commonQuestions: common, ...(settings?.aiConfigured ? { aiEnabled: aiOn } : {}) }));
      setToast({ message: 'Settings saved. Students see them now.', tone: 'success' });
    } catch (err) {
      setToast({ message: errorText(err, 'Could not save the settings.'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!settings) return <LoadingState message="Loading settings..." />;

  const questionOptions = (current: string): SelectMenuOption<string>[] => [
    { value: NO_QUESTION, label: 'None' },
    ...(current && !live.includes(current) ? [{ value: current, label: current, description: 'This answer is not published, so students cannot see it. Choose another.' }] : []),
    ...live.filter(question => question === current || !common.includes(question)).map(question => ({ value: question, label: question })),
  ];

  return (
    <div className="space-y-6">
      <AppointmentSection
        title="When the chatbot can't help"
        description="Shown when there is no answer."
        icon={MessageCircleQuestion}
      >
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={`${ids}-contact`} className="form-label block">Contact text</label>
            <textarea
              id={`${ids}-contact`}
              ref={contactBox}
              rows={4}
              className="form-control resize-none overflow-hidden px-3.5 py-3 text-[14px] font-medium"
              maxLength={1000}
              value={contact}
              onChange={event => setContact(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <p className="form-label">How students see it</p>
            <ContactBox text={contact || '…'} />
          </div>
        </div>
      </AppointmentSection>

      <AppointmentSection
        title="Popular questions on the start screen"
        description="Up to four."
        icon={BookOpen}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {common.map((value, index) => (
            <div key={index} className="space-y-1.5">
              <span id={`${ids}-common-${index}`} className="form-label block">Question {index + 1}</span>
              <SelectMenu<string>
                aria-labelledby={`${ids}-common-${index}`}
                value={value}
                placeholder="None"
                searchPlaceholder="Search published answers"
                options={questionOptions(value)}
                onChange={chosen => setCommon(current => current.map((item, at) => (at === index ? chosen : item)))}
              />
              {value && !live.includes(value) && (
                <p className="text-[12px] font-semibold text-amber-700">This answer is not published, so students cannot see it. Choose another.</p>
              )}
            </div>
          ))}
        </div>
      </AppointmentSection>

      <AppointmentSection title="AI replies" description="Short replies written by AI, using only the published answers." icon={Sparkles}>
        {settings.aiConfigured ? (
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id={`${ids}-ai`} className="text-[14px] font-bold text-slate-800">Reply with AI</p>
              <p id={`${ids}-ai-use`} className="text-[12px] text-slate-500">Used today: {settings.aiUsedToday} of {settings.aiDailyLimit}</p>
              {aiOn && settings.aiUsedToday >= settings.aiDailyLimit ? (
                <p className="text-[12px] font-semibold text-amber-700">The daily limit for AI replies has been reached. Students receive the standard FAQ answers until tomorrow.</p>
              ) : aiOn && settings.aiPaused ? (
                <p className="text-[12px] font-semibold text-amber-700">AI replies are paused for a few minutes because the AI service is limiting requests. Students receive the standard FAQ answers in the meantime.</p>
              ) : null}
            </div>
            <ToggleSwitch id={`${ids}-ai-switch`} checked={aiOn} onChange={setAiOn} labelledBy={`${ids}-ai`} describedBy={`${ids}-ai-use`} className="shrink-0 py-0" />
          </div>
        ) : (
          <p className="text-[13px] text-slate-600">Add the API key on the server to use this.</p>
        )}
      </AppointmentSection>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12px] text-slate-500">{settings.updatedBy ? `Last changed by ${settings.updatedBy}, ${historyTime(settings.updatedAt)}` : ''}</span>
        <PortalButton variant="primary" isLoading={busy} disabled={!contact.trim()} onClick={() => void save()}>Save settings</PortalButton>
      </div>
      <PortalToast message={toast?.message ?? null} tone={toast?.tone ?? 'success'} durationMs={toastDuration(toast?.tone)} onClose={() => setToast(null)} />
    </div>
  );
};

/** FAQ Chatbot for the office (UC29): the answers, what students asked, documents and settings. */
export const AcademicFAQEditor: React.FC<{ view?: Tab | 'entry' | 'new' | 'test'; entryId?: string }> = ({ view = 'entries', entryId }) => {
  const navigate = useNavigate();
  const [answerView, setAnswerView] = useListState<FaqStatus>('FaqEntries', 'view', 'PUBLISHED');
  const [counts, setCounts] = useState<Record<FaqStatus, number> | null>(null);
  const [stats, setStats] = useState<FaqQuestionStats | null>(null);
  const [searchStatus, setSearchStatus] = useState<FaqSearchStatus | null>(null);

  const refresh = useCallback(() => {
    getFaqEntries({ search: '', category: '', status: '', page: 1, pageSize: 1 }).then(result => setCounts(result.statusCounts)).catch(() => undefined);
    getFaqQuestionStats().then(result => setStats(result.stats)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (view !== 'entry' && view !== 'new' && view !== 'test') refresh();
  }, [view, refresh]);

  useEffect(() => {
    getFaqSearchStatus().then(setSearchStatus).catch(() => setSearchStatus(null));
  }, []);

  if (view === 'entry' || view === 'new') return <FaqEntryPage key={entryId ?? 'new'} entryId={view === 'new' ? null : entryId ?? null} />;
  if (view === 'test') return <FaqTestChat />;

  const waiting = stats?.waiting ?? 0;

  return (
    <div id="faq-knowledge-base" className="space-y-6">
      <PageHeader
        title="FAQ Chatbot"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PortalButton icon={FlaskConical} onClick={() => navigate(APP_ROUTES.faqTest)}>Test the chatbot</PortalButton>
            <PortalButton variant="primary" icon={Plus} onClick={() => navigate(APP_ROUTES.faqEntryNew)}>Add FAQ</PortalButton>
          </div>
        }
      />

      {searchStatus?.mode === 'keywords' && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-[13px] font-semibold text-amber-900">
          Search by meaning is unavailable, so the chatbot is matching by keywords only.
        </p>
      )}

      <OfficeToolViews<Tab>
        label="FAQ Chatbot views"
        appearance="workspace"
        value={view}
        onChange={tab => tab !== view && navigate(TAB_ROUTES[tab])}
        options={[
          { value: 'entries', label: 'Answers', icon: BookOpen },
          { value: 'questions', label: waiting ? `Student questions (${waiting})` : 'Student questions', icon: MessageCircleQuestion },
          { value: 'documents', label: 'Documents', icon: FileText },
          { value: 'settings', label: 'Settings', icon: Settings2 },
        ]}
      />

      {view === 'entries' && <AnswersTab view={answerView} onView={setAnswerView} counts={counts} stats={stats} />}
      {view === 'questions' && <QuestionsTab onChanged={refresh} />}
      {view === 'documents' && <FaqDocumentsTab />}
      {view === 'settings' && <SettingsTab />}
    </div>
  );
};
