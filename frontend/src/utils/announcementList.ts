import type { AnnouncementItem, DocumentKind } from '../types';
import type { BadgeTone } from '../components/PortalPrimitives';
import { audiencesOf } from './announcementAudience';
import { formatScheduleMoment } from './announcementSchedule';
import { formatMalaysiaDate } from './malaysiaDateTime';
import { describeProgramme } from './programmeLabel';
import { displaySemester } from './registrySemesters';

export type AnnouncementView = AnnouncementItem['status'] | 'any';
export type AudienceFilter = AnnouncementItem['target'] | 'any';
export type PriorityFilter = AnnouncementItem['priority'] | 'any';

export const ANNOUNCEMENT_VIEWS: readonly AnnouncementView[] = ['Active', 'Scheduled', 'Draft', 'Expired', 'any'];

export const VIEW_LABEL: Record<AnnouncementView, string> = {
  Active: 'Published',
  Scheduled: 'Scheduled',
  Draft: 'Drafts',
  Expired: 'Expired',
  any: 'All',
};

export const STATUS_LOOK: Record<AnnouncementItem['status'], { label: string; tone: BadgeTone }> = {
  Active: { label: 'Published', tone: 'success' },
  Scheduled: { label: 'Scheduled', tone: 'info' },
  Draft: { label: 'Draft', tone: 'warning' },
  Expired: { label: 'Expired', tone: 'neutral' },
};

export const AUDIENCE_LABEL: Record<AnnouncementItem['target'], string> = {
  All: 'Everyone',
  'All Students': 'All students',
  Lecturers: 'Lecturers',
  Staff: 'Staff',
  Coordinators: 'Coordinators',
};

export const DATE_HEADING: Record<AnnouncementView, string> = {
  Active: 'Published',
  Scheduled: 'Publishes',
  Draft: 'Created',
  Expired: 'Published',
  any: 'Date',
};

export const EMPTY_TEXT: Record<AnnouncementView, string> = {
  Active: 'No published announcements.',
  Scheduled: 'No scheduled announcements.',
  Draft: 'No drafts.',
  Expired: 'No expired announcements.',
  any: 'No announcements.',
};

export const programmeName = (programme: string) => describeProgramme(programme).field;

export const announcementName = (item: AnnouncementItem) => item.title.trim() || 'Untitled draft';

/** "Everyone", "All students · Lecturers", or "Students (Data Science)" when narrowed. */
export function audienceLine(item: AnnouncementItem): string {
  const narrowed = [...(item.targetProgrammes ?? []).map(programmeName), ...(item.targetIntakes ?? []).map(displaySemester)].join(', ');
  return audiencesOf(item)
    .map((target) => {
      if (target === 'All Students' && item.targetStudentCount) return `Supervised students (${item.targetStudentCount})`;
      return target === 'All Students' && narrowed ? `Students (${narrowed})` : AUDIENCE_LABEL[target] ?? target;
    })
    .join(' · ');
}

const releaseTime = (item: AnnouncementItem) => (item.status === 'Draft' ? null : item.publishAt);

/** The date in the list: when it was published, when it will be, or when the draft was made. */
export function listDate(item: AnnouncementItem): string {
  const release = releaseTime(item);
  if (!release) return item.dateCreated;
  return item.status === 'Scheduled' ? formatScheduleMoment(release) : formatMalaysiaDate(release);
}

const DAY = 24 * 60 * 60 * 1000;
const MALAYSIA = 8 * 60 * 60 * 1000;

const listDay = (item: AnnouncementItem) => {
  const time = Date.parse(releaseTime(item) ?? `${item.dateCreated} 00:00:00 +0800`);
  return Number.isFinite(time) ? Math.floor((time + MALAYSIA) / DAY) : 0;
};

/** Newest first by the date shown. Scheduled ones start with the next to go out. */
export function sortAnnouncements(items: AnnouncementItem[], view: AnnouncementView): AnnouncementItem[] {
  return view === 'Scheduled'
    ? [...items].sort((a, b) => Date.parse(a.publishAt ?? '') - Date.parse(b.publishAt ?? ''))
    : [...items].sort((a, b) => listDay(b) - listDay(a));
}

export function filterAnnouncements(
  items: AnnouncementItem[],
  { view, audience, priority, search }: { view: AnnouncementView; audience: AudienceFilter; priority: PriorityFilter; search: string },
): AnnouncementItem[] {
  const term = search.trim().toLowerCase();
  return items.filter((item) =>
    (view === 'any' || item.status === view) &&
    (audience === 'any' || audiencesOf(item).includes(audience)) &&
    (priority === 'any' || item.priority === priority) &&
    (!term || [item.title, item.content || item.summary || '', audienceLine(item), item.createdBy || '']
      .some((text) => text.toLowerCase().includes(term))),
  );
}

/** When it runs, shown beside its status: "14 Nov 2026, 9:00 am to 22 Nov 2026, 12:00 am". */
export function announcementPeriod(item: AnnouncementItem): string {
  const starts = formatScheduleMoment(item.publishAt);
  const ends = formatScheduleMoment(item.expiresAt);
  if (item.status === 'Draft') {
    return `${starts ? `Publishes ${starts}` : `Created ${item.dateCreated}`}${ends ? `, expires ${ends}` : ''}`;
  }
  return `${starts || item.dateCreated}${ends ? ` to ${ends}` : ''}`;
}

const KINDS: Record<string, DocumentKind> = {
  pdf: 'PDF', doc: 'DOCX', docx: 'DOCX', xls: 'XLSX', xlsx: 'XLSX', ppt: 'PPTX', pptx: 'PPTX', png: 'IMAGE', jpg: 'IMAGE', jpeg: 'IMAGE',
};

export const attachmentKind = (name: string): DocumentKind | null => KINDS[name.split('.').pop()?.toLowerCase() ?? ''] ?? null;
