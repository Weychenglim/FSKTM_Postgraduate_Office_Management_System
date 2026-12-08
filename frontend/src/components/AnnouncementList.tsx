import React, { useState } from 'react';
import { ChevronRight, Paperclip, Plus } from 'lucide-react';
import type { AnnouncementItem } from '../types';
import {
  ANNOUNCEMENT_VIEWS,
  AUDIENCE_LABEL,
  DATE_HEADING,
  EMPTY_TEXT,
  STATUS_LOOK,
  VIEW_LABEL,
  announcementName,
  audienceLine,
  filterAnnouncements,
  listDate,
  sortAnnouncements,
  type AnnouncementView,
  type AudienceFilter,
  type PriorityFilter,
} from '../utils/announcementList';
import { useListState } from './ListState';
import { ListChips, ListFiltersButton, ListSearch, ListToolbar, ListToolbarRow } from './ListToolbar';
import { PageHeader, PortalButton, StatusBadge } from './PortalPrimitives';
import { WORKSPACE_PAGE_SIZE, WorkspacePagination, workspacePageSize } from './RequestWorkspacePrimitives';
import { SelectMenu, type SelectMenuOption } from './SelectMenu';
import { ErrorState, LoadingState } from './StateViews';

const AUDIENCE_OPTIONS: SelectMenuOption<AudienceFilter>[] = [
  { value: 'any', label: 'All audiences', triggerLabel: 'All' },
  ...(['All', 'All Students', 'Lecturers', 'Staff', 'Coordinators'] as const).map((target) => ({ value: target, label: AUDIENCE_LABEL[target] })),
];

const PRIORITY_OPTIONS: SelectMenuOption<PriorityFilter>[] = [
  { value: 'any', label: 'All priorities', triggerLabel: 'All' },
  ...(['Urgent', 'Info', 'General'] as const).map((priority) => ({ value: priority, label: priority })),
];

export const AnnouncementList: React.FC<{
  items: AnnouncementItem[];
  loading: boolean;
  error: string | null;
  view: AnnouncementView;
  onView: (view: AnnouncementView) => void;
  onRetry: () => void;
  onOpen: (item: AnnouncementItem) => void;
  onCreate: () => void;
}> = ({ items, loading, error, view, onView, onRetry, onOpen, onCreate }) => {
  const [search, setSearch] = useListState('Announcements', 'search', '');
  const [audience, setAudience] = useListState<AudienceFilter>('Announcements', 'audience', 'any');
  const [priority, setPriority] = useListState<PriorityFilter>('Announcements', 'priority', 'any');
  const [page, setPage] = useListState('Announcements', 'page', 1);
  const [pageSize, setPageSize] = useListState('Announcements', 'pageSize', WORKSPACE_PAGE_SIZE);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const found = sortAnnouncements(filterAnnouncements(items, { view, audience, priority, search }), view);
  const pageCount = Math.max(1, Math.ceil(found.length / pageSize));
  const current = Math.min(page, pageCount);
  const shown = found.slice((current - 1) * pageSize, current * pageSize);

  const activeFilters = (audience === 'any' ? 0 : 1) + (priority === 'any' ? 0 : 1);
  const narrowed = activeFilters > 0 || search.trim() !== '';
  const showStatus = view === 'any';
  const columns = showStatus ? 5 : 4;

  const clear = () => {
    setSearch('');
    setAudience('any');
    setPriority('any');
    setPage(1);
  };
  const clearButton = <PortalButton variant="ghost" size="md" onClick={clear}>Clear filters</PortalButton>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Announcements"
        actions={<PortalButton variant="primary" icon={Plus} onClick={onCreate}>New announcement</PortalButton>}
      />

      <section aria-label="Announcements" className="portal-table app-card overflow-hidden shadow-3xs">
        <div className="p-4 sm:p-5">
          <ListToolbar>
            <ListChips
              label="Show announcements by status"
              value={view}
              options={ANNOUNCEMENT_VIEWS.map((option) => ({
                value: option,
                label: VIEW_LABEL[option],
                count: loading || error ? null : option === 'any' ? items.length : items.filter((item) => item.status === option).length,
              }))}
              onChange={(next) => {
                onView(next);
                setPage(1);
              }}
            />
            <ListToolbarRow>
              <ListSearch
                label="Search announcements"
                placeholder="Search announcements"
                value={search}
                onChange={(text) => {
                  setSearch(text);
                  if (text.trim() && view !== 'any') onView('any');
                  setPage(1);
                }}
              />
              <ListFiltersButton open={filtersOpen} active={activeFilters} onToggle={() => setFiltersOpen((open) => !open)} />
              {!filtersOpen && narrowed && clearButton}
            </ListToolbarRow>
            {filtersOpen && (
              <ListToolbarRow>
                <SelectMenu<AudienceFilter>
                  variant="filter"
                  prefix="Audience"
                  aria-label="Filter by audience"
                  value={audience}
                  options={AUDIENCE_OPTIONS}
                  onChange={(next) => {
                    setAudience(next);
                    setPage(1);
                  }}
                />
                <SelectMenu<PriorityFilter>
                  variant="filter"
                  prefix="Priority"
                  aria-label="Filter by priority"
                  value={priority}
                  options={PRIORITY_OPTIONS}
                  onChange={(next) => {
                    setPriority(next);
                    setPage(1);
                  }}
                />
                {narrowed && clearButton}
              </ListToolbarRow>
            )}
          </ListToolbar>
        </div>

        <table className="data-table">
          <thead>
            <tr className="data-thead border-t bg-slate-50 select-none">
              <th scope="col" className="data-th">Announcement</th>
              <th scope="col" className="data-th hidden md:table-cell md:w-[26%]">Audience</th>
              <th scope="col" className="data-th table-fit hidden md:table-cell">{DATE_HEADING[view]}</th>
              {showStatus && <th scope="col" className="data-th table-fit hidden md:table-cell">Status</th>}
              <th scope="col" className="data-th table-open"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns} className="p-0"><LoadingState message="Loading announcements…" /></td></tr>
            ) : error ? (
              <tr><td colSpan={columns} className="p-0"><ErrorState message={error} onRetry={onRetry} /></td></tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={columns} className="px-4 py-12 text-center text-sm font-medium text-slate-500">
                  {narrowed ? 'No matching announcements.' : EMPTY_TEXT[view]}
                </td>
              </tr>
            ) : shown.map((item) => {
              const name = announcementName(item);
              const look = STATUS_LOOK[item.status];
              return (
                <tr
                  key={item.id}
                  className="data-row cursor-pointer"
                  onClick={() => {
                    if (!window.getSelection()?.toString()) onOpen(item);
                  }}
                >
                  <td className="data-td">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="table-primary">{name}</span>
                      {item.priority === 'Urgent' && <StatusBadge tone="danger" className="!px-2 !py-0.5">Urgent</StatusBadge>}
                      {item.attachmentName && (
                        <>
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="sr-only">Has an attachment</span>
                        </>
                      )}
                    </div>
                    <p className="table-note md:hidden">
                      {audienceLine(item)} · <span className="whitespace-nowrap">{listDate(item)}</span>{showStatus && ` · ${look.label}`}
                    </p>
                  </td>
                  <td className="data-td hidden md:table-cell">{audienceLine(item)}</td>
                  <td className="data-td table-fit hidden md:table-cell">{listDate(item)}</td>
                  {showStatus && <td className="data-td table-fit hidden md:table-cell"><StatusBadge tone={look.tone}>{look.label}</StatusBadge></td>}
                  <td className="data-td table-open">
                    <button
                      type="button"
                      aria-label={`Open "${name}"`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-navy cursor-pointer"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(item);
                      }}
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {!loading && !error && found.length > 0 && (
          <div className="px-4 pb-5 pt-4 leading-normal lg:px-5">
            <WorkspacePagination
              showButtons
              page={current}
              pageCount={pageCount}
              total={found.length}
              noun="announcements"
              onPage={setPage}
              pageSize={pageSize}
              onPageSize={(size) => {
                setPageSize(workspacePageSize(size));
                setPage(1);
              }}
            />
          </div>
        )}
      </section>
    </div>
  );
};
