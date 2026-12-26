import type { SelectMenuOption } from '../components/SelectMenu';
import { formatSemesterLifecycle } from './academicSemesters';

// These shortcuts stay outside session headings, in their original positions.
const shortcuts = new Set(['', 'All', 'All semesters', 'All Semesters', 'none', 'active', 'all', 'unassigned']);

/** Decorate the supplied choices only. A session label does not imply lifecycle status. */
export function semesterMenuOptions<T extends string>(options: SelectMenuOption<T>[]): SelectMenuOption<T>[] {
  const groups = new Map<string, SelectMenuOption<T>[]>([
    ['Current', []], ['Upcoming', []], ['Drafts', []], ['Previous', []],
  ]);
  const before: SelectMenuOption<T>[] = [];
  const after: SelectMenuOption<T>[] = [];
  for (const option of options) {
    const status = option.semesterStatus;
    if (!status && !option.group && shortcuts.has(option.value)) {
      (option.value === 'none' ? after : before).push(option);
      continue;
    }
    const session = option.label.match(/\b\d{4}\/\d{4}\b/)?.[0];
    const group = option.group ?? (status === 'ACTIVE' ? 'Current'
      : status === 'DRAFT' ? 'Drafts'
      : status && ['CLOSED', 'EXPIRED', 'ARCHIVED'].includes(status) ? 'Previous'
      : session ?? 'Semesters');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push({
      ...option, group, description: status ? formatSemesterLifecycle(status) : option.description,
    });
  }
  return [...before, ...Array.from(groups.values()).flat(), ...after];
}
