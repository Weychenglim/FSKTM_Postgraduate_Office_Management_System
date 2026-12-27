/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Check, ChevronDown } from 'lucide-react';
import type { GraduationItem, GraduationOverview, GraduationResult } from '../services/registrySemestersApi';
import { getGraduationOverview, graduateStudents } from '../services/registrySemestersApi';
import { APP_ROUTES } from '../constants/routes';
import { filterPeople, fixLink, shortSemester, studentCount } from '../utils/registrySemesters';
import { DialogShell } from './DocumentDialogs';
import { PortalButton, StatusBadge } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { PeopleFilters, PersonRow, PersonTickRow, SelectionBar } from './RegistryPersonRow';
import { SelectMenu } from './SelectMenu';
import { ErrorState, LoadingState } from './StateViews';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const FIRST_NAMES = 6;
const FIRST_GRID = 10;
const BATCH = 50;
type View = 'all' | 'ready' | 'check';

const ItemLines: React.FC<{ matric: string; items: GraduationItem[]; tone: 'amber' | 'rose' }> = ({ matric, items, tone }) => (
  <ul className={`mt-1 space-y-0.5 text-[12.5px] font-semibold ${tone === 'rose' ? 'text-rose-700' : 'text-amber-800'}`}>
    {items.map(item => {
      const link = fixLink(item, matric);
      return (
        <li key={`${item.code}:${item.recordId ?? ''}:${item.text}`}>
          {item.text}{' '}
          {link && <Link to={link.to} className="font-bold text-blue-700 hover:text-blue-900">{link.label}</Link>}
        </li>
      );
    })}
  </ul>
);

const nameList = (students: Array<{ name: string }>) => {
  const names = students.slice(0, FIRST_NAMES).map(student => student.name).join(', ');
  return students.length > FIRST_NAMES ? `${names} and ${students.length - FIRST_NAMES} more` : names;
};

const byReason = (skipped: GraduationResult['skipped']) => {
  const groups = new Map<string, Array<{ name: string }>>();
  for (const student of skipped) {
    const names = groups.get(student.why) ?? [];
    names.push({ name: student.name || student.matric });
    groups.set(student.why, names);
  }
  return [...groups];
};

const NameGrid: React.FC<{ people: Array<{ matric: string; name: string }> }> = ({ people }) => (
  <div className="space-y-1.5">
    <ol aria-label="Students" className="grid list-decimal gap-x-8 gap-y-1 pl-5 text-[13.5px] font-semibold text-slate-800 sm:grid-cols-2">
      {people.slice(0, FIRST_GRID).map(person => (
        <li key={person.matric}>
          {person.name} <span className="font-mono text-[12px] font-medium text-slate-500">{person.matric}</span>
        </li>
      ))}
    </ol>
    {people.length > FIRST_GRID && <p className="pl-5 text-[13px] font-semibold text-slate-500">and {people.length - FIRST_GRID} more</p>}
  </div>
);

/** Nobody starts ticked, because the portal can't see CGPA or credits. */
export const RecordGraduations: React.FC = () => {
  const navigate = useNavigate();
  const titleId = useId();
  const [overview, setOverview] = useState<GraduationOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<View>('all');
  const [programme, setProgramme] = useState('All');
  const [intake, setIntake] = useState('All');
  const [query, setQuery] = useState('');
  const [showStopped, setShowStopped] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [lastSemester, setLastSemester] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<GraduationResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    getGraduationOverview()
      .then(data => { if (!cancelled) setOverview(data); })
      .catch(err => { if (!cancelled) setLoadError(errorText(err, 'Could not load the students.')); });
    return () => { cancelled = true; };
  }, [reload]);

  const everyone = useMemo(() => [...(overview?.ready ?? []), ...(overview?.check ?? [])].sort((a, b) => Number(Boolean(b.onP2)) - Number(Boolean(a.onP2))), [overview]);
  const lastOptions = useMemo(() => (overview?.lastSemesters ?? []).map(row => ({ value: `${row.session}|${row.term}`, label: shortSemester(row.label) })), [overview]);
  const lastValue = lastSemester || lastOptions[0]?.value || '';
  const filters = { programme, intake, query };
  const matching = filterPeople(everyone, filters);
  const stopped = filterPeople(overview?.stop ?? [], filters);
  const shown = view === 'all' ? matching : matching.filter(student => student.group === view);
  const going = everyone.filter(student => picked.has(student.matric));
  const early = going.filter(student => student.early);
  const review = going.filter(student => student.group === 'check' && !student.early);
  const allShownTicked = shown.length > 0 && shown.every(student => picked.has(student.matric));

  const toggle = (matric: string, on: boolean) => setPicked(current => {
    const next = new Set(current);
    if (on) next.add(matric);
    else next.delete(matric);
    return next;
  });

  const tickShown = (on: boolean) => setPicked(current => {
    const next = new Set(current);
    for (const student of shown) {
      if (on) next.add(student.matric);
      else next.delete(student.matric);
    }
    return next;
  });

  const again = () => {
    setDone(null);
    setPicked(new Set());
    setReload(value => value + 1);
  };

  const markGraduated = async () => {
    setBusy(true);
    setProblem(null);
    setSaved(0);
    const [lastSession, lastTerm] = lastValue.split('|');
    const result: GraduationResult = { graduated: [], skipped: [] };
    for (let start = 0; start < going.length; start += BATCH) {
      const part = going.slice(start, start + BATCH);
      try {
        const answer = await graduateStudents({ matrics: part.map(student => student.matric), earlyApproved: part.filter(student => student.early).map(student => student.matric), lastSession, lastTerm });
        result.graduated.push(...answer.graduated);
        result.skipped.push(...answer.skipped);
        setSaved(start + part.length);
      } catch (err) {
        if (start === 0) {
          setProblem(errorText(err, 'Could not save this.'));
          setBusy(false);
          return;
        }
        const why = errorText(err, 'Could not save this.');
        result.skipped.push(...going.slice(start).map(student => ({ matric: student.matric, name: student.name, why })));
        break;
      }
    }
    setBusy(false);
    setConfirming(false);
    setDone(result);
  };

  const page = (children: React.ReactNode) => (
    <RecordPage title="Graduation" backLabel="Back to Student Registry" onBack={() => navigate(APP_ROUTES.registry)} dirty={!done && picked.size > 0} busy={busy}>
      {children}
    </RecordPage>
  );

  if (loadError) return page(<ErrorState message={loadError} onRetry={() => setReload(value => value + 1)} />);
  if (!overview) return page(<LoadingState message="Loading the students..." />);

  if (done) {
    return page(
      <section aria-label="Result" className="app-card space-y-4 p-6">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Check className="h-7 w-7" aria-hidden="true" /></span>
          <h3 className="text-[20px] font-extrabold text-brand-navy">{studentCount(done.graduated.length)} graduated</h3>
          <p className="text-[13.5px] text-slate-500">{nameList(done.graduated)}</p>
        </div>
        {done.skipped.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-[13.5px] font-extrabold text-amber-900">{studentCount(done.skipped.length)} skipped</p>
            <ul className="mt-1 space-y-0.5 text-[13px] text-amber-900">
              {byReason(done.skipped).map(([why, people]) => <li key={why}>{nameList(people)}: {why}</li>)}
            </ul>
          </div>
        )}
        <div className="flex justify-center"><PortalButton onClick={again}>Done</PortalButton></div>
      </section>,
    );
  }

  const tooEarly = overview.tooEarly > 0 && <p className="text-[13px] text-slate-500">Not yet at the minimum number of semesters: {studentCount(overview.tooEarly)}.</p>;
  const pills: Array<[View, string, number]> = [
    ['all', 'All', matching.length],
    ['ready', 'No issues', matching.filter(student => student.group === 'ready').length],
    ['check', 'Needs review', matching.filter(student => student.group === 'check').length],
  ];

  return page(
    <div className="space-y-5">
      <section aria-label="Students who can be marked as graduated" className="app-card">
        <div className="space-y-3 p-5 sm:p-6">
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
            {pills.map(([value, label, count]) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-bold transition cursor-pointer ${view === value ? 'border-brand-navy bg-brand-navy text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                {label}
                <span className={view === value ? 'text-white/70' : 'text-slate-400'}>{count}</span>
              </button>
            ))}
          </div>
          <PeopleFilters people={[...everyone, ...overview.stop]} programme={programme} intake={intake} query={query} onProgramme={setProgramme} onIntake={setIntake} onQuery={setQuery} />
        </div>
        {shown.length > 0 && (
          <label className="flex cursor-pointer items-center gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[13px] font-bold text-brand-navy sm:px-6">
            <input type="checkbox" className="h-[18px] w-[18px] cursor-pointer" checked={allShownTicked} onChange={event => tickShown(event.target.checked)} />
            Select all ({shown.length})
          </label>
        )}
        {shown.length ? (
          <ul aria-label="Students" className="divide-y divide-slate-100 border-t border-slate-200">
            {shown.map(student => (
              <PersonTickRow
                key={student.matric}
                person={student}
                checked={picked.has(student.matric)}
                onChange={on => toggle(student.matric, on)}
                detail={student.group === 'check' ? <ItemLines matric={student.matric} items={student.items} tone="amber" /> : undefined}
                badge={student.onP2 ? <StatusBadge tone="info">In RP2</StatusBadge> : <StatusBadge tone={student.group === 'ready' ? 'success' : 'warning'}>{student.group === 'ready' ? 'No issues' : 'Needs review'}</StatusBadge>}
              />
            ))}
          </ul>
        ) : <p className="px-6 py-10 text-center text-[13px] font-semibold text-slate-400">No students.</p>}
        {stopped.length > 0 && (
          <div className="border-t border-slate-200">
            <button type="button" aria-expanded={showStopped} onClick={() => setShowStopped(value => !value)} className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left text-[13px] font-bold text-brand-navy hover:bg-slate-50 sm:px-6 cursor-pointer">
              {studentCount(stopped.length)} cannot be marked as graduated yet
              <ChevronDown className={`h-4 w-4 transition ${showStopped ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {showStopped && (
              <ul className="divide-y divide-slate-100 px-5 pb-4 sm:px-6">
                {stopped.map(student => <PersonRow key={student.matric} person={student} detail={<ItemLines matric={student.matric} items={student.items.filter(item => item.level === 'stop')} tone="rose" />} />)}
              </ul>
            )}
          </div>
        )}
        {tooEarly && <div className="border-t border-slate-200 px-5 py-3 sm:px-6">{tooEarly}</div>}
      </section>

      {picked.size > 0 && (
        <SelectionBar
          count={picked.size}
          label={`Mark ${picked.size} as graduated`}
          onClear={() => setPicked(new Set())}
          onAction={() => { setProblem(null); setConfirming(true); }}
        />
      )}

      <DialogShell
        title={`Mark ${studentCount(going.length)} as graduated?`}
        titleId={titleId}
        isOpen={confirming}
        busy={busy}
        onClose={() => setConfirming(false)}
        footer={<>
          <PortalButton disabled={busy} onClick={() => setConfirming(false)}>Cancel</PortalButton>
          <PortalButton variant="primary" isLoading={busy} disabled={!lastValue} onClick={() => void markGraduated()}>Mark as graduated</PortalButton>
        </>}
      >
        <NameGrid people={going} />
        <label className="flex flex-col gap-1.5 form-label mb-0">
          Last semester
          <SelectMenu semesterMenu value={lastValue} options={lastOptions} onChange={setLastSemester} disabled={busy} aria-label="Last semester" />
        </label>
        {(early.length > 0 || review.length > 0) && (
          <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-900">
            {early.length > 0 && <p>Approved to finish early: {nameList(early)}.</p>}
            {review.length > 0 && <p>Needs review: {nameList(review)}.</p>}
          </div>
        )}
        <p className="text-[13.5px] text-slate-600">Their supervisor and panel appointments will close, and each student will get a notice.</p>
        {busy && going.length > BATCH && <p className="text-[13px] font-semibold text-slate-600">Saving {saved} of {going.length}...</p>}
        {problem && <p role="alert" className="text-[13px] font-semibold text-rose-700">{problem}</p>}
      </DialogShell>
    </div>,
  );
};
