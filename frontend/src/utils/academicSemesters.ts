import type {AcademicSemester} from '../types/academicSemester';
import {malaysiaCalendarDay} from './malaysiaDateTime';

const WORDS: Record<string, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  EXPIRED: 'Expired',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived',
  SEMESTER_I: 'Semester I',
  SEMESTER_II: 'Semester II',
  SPECIAL: 'Special semester',
};

export function isConsecutiveAcademicSession(value: string): boolean {
  const match = /^(\d{4})\/(\d{4})$/.exec(value.trim());
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1);
}

export function formatSemesterLifecycle(value: string): string {
  return WORDS[value] ?? value;
}

export const effectiveSemesterStatus = (semester: AcademicSemester) =>
  semester.effectiveStatus ?? semester.lifecycleStatus;

export const isOperationalSemester = (semester: AcademicSemester) =>
  semester.lifecycleStatus !== 'ARCHIVED';

export const isHistoricalSemester = (semester: AcademicSemester) =>
  isOperationalSemester(semester) && ['EXPIRED', 'CLOSED'].includes(effectiveSemesterStatus(semester));

export const isPlanningDraft = (semester: AcademicSemester, today = malaysiaCalendarDay()) =>
  semester.lifecycleStatus === 'DRAFT' && semester.endsOn >= today;

export const canEditOperationalSemester = (semester: AcademicSemester | null | undefined) =>
  !!semester && isOperationalSemester(semester) && ['ACTIVE', 'DRAFT'].includes(effectiveSemesterStatus(semester));

export const canSetUpEvaluationPeriod = (semester: AcademicSemester | null | undefined) =>
  !!semester && isOperationalSemester(semester) &&
  (effectiveSemesterStatus(semester) === 'ACTIVE' || isPlanningDraft(semester));

function newestSemesterFirst(a: AcademicSemester, b: AcademicSemester) {
  return b.endsOn.localeCompare(a.endsOn) || b.startsOn.localeCompare(a.startsOn) || b.id - a.id;
}

export function operationalSemesterChoices(rows: AcademicSemester[], selectedId: number | null = null, today = malaysiaCalendarDay()) {
  const semesters = [...new Map(rows.filter(isOperationalSemester).map(row => [row.id, row])).values()];
  const current = semesters.find(row => effectiveSemesterStatus(row) === 'ACTIVE');
  const upcoming = semesters.filter(row => isPlanningDraft(row, today))
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.id - b.id);
  const history = semesters.filter(isHistoricalSemester).sort(newestSemesterFirst);
  const previous = history[0];
  const selected = semesters.find(row => row.id === selectedId);
  const extra = selected && selected !== current && selected !== previous && !upcoming.includes(selected) ? selected : undefined;
  const groups = [
    { label: 'Current', semesters: current ? [current] : [] },
    { label: 'Upcoming', semesters: upcoming },
    { label: 'Previous', semesters: previous ? [previous] : [] },
    { label: extra && isHistoricalSemester(extra) ? 'Selected history' : 'Selected semester', semesters: extra ? [extra] : [] },
  ].filter(group => group.semesters.length);
  return { current, upcoming, previous, history, groups, selected };
}

export function resolveOperationalSemester(rows: AcademicSemester[], search: string): AcademicSemester | null {
  const requested = new URLSearchParams(search).get('semester');
  if (requested !== null) {
    return /^[1-9]\d*$/.test(requested)
      ? rows.find(row => row.id === Number(requested) && isOperationalSemester(row)) ?? null
      : null;
  }
  const {current, upcoming, previous} = operationalSemesterChoices(rows);
  return current ?? upcoming[0] ?? previous ?? null;
}

export function groupSemesterHistory(rows: AcademicSemester[]) {
  const groups = new Map<string, AcademicSemester[]>();
  for (const row of [...rows].sort(newestSemesterFirst)) {
    const session = groups.get(row.academicSession);
    if (session) session.push(row);
    else groups.set(row.academicSession, [row]);
  }
  return [...groups].sort(([a], [b]) => b.localeCompare(a));
}

export function validateSemesterDates(startsOn: string, endsOn: string): string | null {
  if (!startsOn || !endsOn) return 'Start and end dates are required.';
  if (endsOn < startsOn) return 'End date must be on or after the start date.';
  return null;
}

export function academicSemesterErrorMessage(error: unknown): string {
  if (
    typeof error === 'object'
    && error !== null
    && 'status' in error
    && (error as { status?: number }).status === 409
    && 'message' in error
  ) {
    return String((error as { message: unknown }).message);
  }
  return 'Semester changes could not be saved. Try again.';
}
