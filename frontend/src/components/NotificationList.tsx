import React from 'react';
import { CheckCheck, ChevronRight, Mail, MailOpen, Paperclip } from 'lucide-react';
import type { NotificationItem } from '../types';
import {
  EMPTY_TEXT,
  NOTIFICATION_VIEWS,
  VIEW_LABEL,
  categoryOf,
  detailOf,
  filterNotifications,
  inView,
  receivedDate,
  type NotificationView,
} from '../utils/notificationList';
import { useListState } from './ListState';
import { ListChips, ListSearch, ListToolbar, ListToolbarRow } from './ListToolbar';
import { PageHeader, PortalButton, StatusBadge, StatusDot } from './PortalPrimitives';
import { WORKSPACE_PAGE_SIZE, WorkspacePagination, workspacePageSize } from './RequestWorkspacePrimitives';
import { ErrorState, LoadingState } from './StateViews';

const ROW_BUTTON = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-navy cursor-pointer';

export const NotificationList: React.FC<{
  items: NotificationItem[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onRetry: () => void;
  onOpen: (item: NotificationItem) => void;
  onToggleRead: (item: NotificationItem) => void;
  onMarkAllRead: () => void;
}> = ({ items, loading, error, onBack, onRetry, onOpen, onToggleRead, onMarkAllRead }) => {
  const [view, setView] = useListState<NotificationView>('Notifications', 'view', 'any');
  const [search, setSearch] = useListState('Notifications', 'search', '');
  const [page, setPage] = useListState('Notifications', 'page', 1);
  const [pageSize, setPageSize] = useListState('Notifications', 'pageSize', WORKSPACE_PAGE_SIZE);

  const found = filterNotifications(items, view, search);
  const pageCount = Math.max(1, Math.ceil(found.length / pageSize));
  const current = Math.min(page, pageCount);
  const shown = found.slice((current - 1) * pageSize, current * pageSize);
  const firstLoad = loading && items.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Announcements"
        backLabel="Back to Dashboard"
        onBack={onBack}
        actions={items.some((item) => item.isUnread) ? <PortalButton icon={CheckCheck} onClick={onMarkAllRead}>Mark all as read</PortalButton> : undefined}
      />

      <section aria-label="Notifications" className="portal-table app-card overflow-hidden shadow-3xs">
        <div className="p-4 sm:p-5">
          <ListToolbar>
            <ListChips
              label="Show notifications"
              value={view}
              options={NOTIFICATION_VIEWS.map((option) => ({
                value: option,
                label: VIEW_LABEL[option],
                count: firstLoad || error ? null : items.filter((item) => inView(item, option)).length,
              }))}
              onChange={(next) => {
                setView(next);
                setPage(1);
              }}
            />
            <ListToolbarRow>
              <ListSearch
                label="Search notifications"
                placeholder="Search notifications"
                value={search}
                onChange={(text) => {
                  setSearch(text);
                  if (text.trim()) setView('any');
                  setPage(1);
                }}
              />
            </ListToolbarRow>
          </ListToolbar>
        </div>

        <table className="data-table">
          <thead>
            <tr className="data-thead border-t bg-slate-50 select-none">
              <th scope="col" className="data-th">Notification</th>
              <th scope="col" className="data-th hidden md:table-cell md:w-[24%]">Category</th>
              <th scope="col" className="data-th table-fit hidden md:table-cell">Received</th>
              <th scope="col" className="data-th table-fit"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {firstLoad ? (
              <tr><td colSpan={4} className="p-0"><LoadingState message="Loading notifications…" /></td></tr>
            ) : error ? (
              <tr><td colSpan={4} className="p-0"><ErrorState message={error} onRetry={onRetry} /></td></tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-12 text-center text-sm font-medium text-slate-500">
                  {search.trim() ? 'No matching notifications.' : EMPTY_TEXT[view]}
                </td>
              </tr>
            ) : shown.map((item) => {
              const detail = detailOf(item);
              return (
                <tr
                  key={item.id}
                  className="data-row cursor-pointer"
                  onClick={() => {
                    if (!window.getSelection()?.toString()) onOpen(item);
                  }}
                >
                  <td className="data-td">
                    <div className="flex gap-3">
                      <StatusDot tone="info" className={`mt-1.5 !h-2 !w-2 ${item.isUnread ? '' : 'invisible'}`} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className={`table-primary ${item.isUnread ? '!font-bold !text-brand-navy' : '!font-medium !text-slate-700'}`}>
                            {item.isUnread && <span className="sr-only">Unread: </span>}
                            {item.title}
                          </span>
                          {item.priority === 'high' && <StatusBadge tone="danger" className="!px-2 !py-0.5">Urgent</StatusBadge>}
                          {item.attachmentName && (
                            <>
                              <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                              <span className="sr-only">Has an attachment</span>
                            </>
                          )}
                        </div>
                        {detail && <p className="table-note">{detail}</p>}
                        <p className="table-note md:hidden">{categoryOf(item)} · <span className="whitespace-nowrap">{receivedDate(item)}</span></p>
                      </div>
                    </div>
                  </td>
                  <td className="data-td hidden md:table-cell">{categoryOf(item)}</td>
                  <td className="data-td table-fit hidden md:table-cell">{receivedDate(item)}</td>
                  <td className="data-td table-fit !pl-0 text-right whitespace-nowrap">
                    <button
                      type="button"
                      className={ROW_BUTTON}
                      title={item.isUnread ? 'Mark as read' : 'Mark as unread'}
                      aria-label={item.isUnread ? `Mark "${item.title}" as read` : `Mark "${item.title}" as unread`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleRead(item);
                      }}
                    >
                      {item.isUnread ? <Mail className="h-4 w-4" aria-hidden="true" /> : <MailOpen className="h-4 w-4" aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className={ROW_BUTTON}
                      aria-label={`Open "${item.title}"`}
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

        {!firstLoad && !error && found.length > 0 && (
          <div className="px-4 pb-5 pt-4 leading-normal lg:px-5">
            <WorkspacePagination
              showButtons
              page={current}
              pageCount={pageCount}
              total={found.length}
              noun="notifications"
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
