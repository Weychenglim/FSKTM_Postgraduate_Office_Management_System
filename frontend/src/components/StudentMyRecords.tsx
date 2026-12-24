/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Student "My Profile" (UC06): the profile plus every record linked to it.
// Supervisor, Panel and research changes come from the progress dossier, letters from
// the issued-letter register, announcements from the notification feed, files
// from File Management.

import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, MailOpen, Megaphone, Users } from 'lucide-react';
import { PageHeader, SegmentedControl, StatusBadge } from './PortalPrimitives';
import { useDecisionFeedback, type FeedbackTone } from './DecisionFeedback';
import { StatCard } from './StatCard';
import { LoadingState, ErrorState } from './StateViews';
import { StudentLetterRequests } from './IssuedLetters';
import { projectStageLabel } from './AttentionProjectStage';
import { WORKSPACE_PAGE_SIZE, TablePagination, WorkspacePagination, workspacePageSize } from './RequestWorkspacePrimitives';
import { ResearchChanges } from './StudentSupervisionTab';
import { DemoUser, GeneratedLetter, PortalDocument, StudentProgressDossier } from '../types';
import { getMyLetterRequests, getStudentProgressDossier, inactiveStudentReason } from '../services';
import { getDocuments } from '../services/filesApi';
import { useNotifications } from '../context/NotificationsContext';
import { APP_ROUTES, routeForDocument } from '../constants/routes';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { displaySemester } from '../utils/registrySemesters';
import { notificationRoute } from '../utils/notificationLinks';
import { receivedMoment } from '../utils/notificationList';
import {
  RECORD_CATEGORIES,
  RecordCategory,
  announcementItems,
  appointmentRows,
  recordCounts,
} from '../utils/myRecords';

interface StudentMyRecordsProps {
  currentUser: DemoUser;
  onNavigate: (route: string) => void;
}

const TAB_LABELS: Record<RecordCategory, string> = {
  appointments: 'Supervisor & Panel',
  letters: 'Letters',
  announcements: 'Announcements',
  files: 'Files',
};

const shownDate = (value: string | null) => (value ? formatMalaysiaDate(value) : '-');

const NoRecords: React.FC<{ colSpan: number; text?: string }> = ({ colSpan, text = 'No records found.' }) => (
  <tr>
    <td colSpan={colSpan} className="px-5 py-12 text-center text-slate-400 font-semibold">{text}</td>
  </tr>
);

const ProfileField: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="min-w-0">
    <span className="mb-1 block text-sm font-bold text-slate-900">{label}</span>
    <span className="block text-sm font-normal leading-5 text-slate-600 break-words">{value || '-'}</span>
  </div>
);

export const StudentMyRecords: React.FC<StudentMyRecordsProps> = ({ currentUser, onNavigate }) => {
  const { items: notifications } = useNotifications();
  const [tab, setTab] = useState<RecordCategory>('appointments');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(WORKSPACE_PAGE_SIZE);
  const feedback = useDecisionFeedback();
  const showToast = (message: string, tone: FeedbackTone = 'success') => feedback?.(message, tone);

  const [dossier, setDossier] = useState<StudentProgressDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(true);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const [letters, setLetters] = useState<GeneratedLetter[]>([]);
  const [lettersLoading, setLettersLoading] = useState(true);
  const [lettersError, setLettersError] = useState<string | null>(null);
  const [files, setFiles] = useState<PortalDocument[]>([]);
  const [fileCount, setFileCount] = useState(0);
  const [filePage, setFilePage] = useState(1);
  const [filePageSize, setFilePageSize] = useState(WORKSPACE_PAGE_SIZE);
  const [fileAttempt, setFileAttempt] = useState(0);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesError, setFilesError] = useState<string | null>(null);

  const loadDossier = useCallback(() => {
    if (!currentUser.studentId) {
      setDossierError('Your student record is not set up yet. Please contact the postgraduate office.');
      setDossierLoading(false);
      return;
    }
    setDossierLoading(true);
    setDossierError(null);
    getStudentProgressDossier(currentUser.studentId)
      .then(setDossier)
      .catch((err) => setDossierError(err instanceof Error ? err.message : 'Failed to load your records.'))
      .finally(() => setDossierLoading(false));
  }, [currentUser.studentId]);

  const loadLetters = useCallback(() => {
    setLettersLoading(true);
    setLettersError(null);
    getMyLetterRequests()
      .then(setLetters)
      .catch((err) => setLettersError(inactiveStudentReason(err) ?? (err instanceof Error ? err.message : 'Failed to load your letters.')))
      .finally(() => setLettersLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    setFilesLoading(true);
    setFilesError(null);
    getDocuments({ view: 'all' }, (filePage - 1) * filePageSize, filePageSize)
      .then(({ results, count }) => {
        if (!active) return;
        setFileCount(count);
        setFiles(results);
        setFilePage(Math.min(filePage, Math.max(1, Math.ceil(count / filePageSize))));
      })
      .catch((err) => {
        if (active) setFilesError(err instanceof Error ? err.message : 'Failed to load your files.');
      })
      .finally(() => { if (active) setFilesLoading(false); });
    return () => { active = false; };
  }, [currentUser.studentId, filePage, filePageSize, fileAttempt]);

  useEffect(() => {
    loadDossier();
    loadLetters();
  }, [loadDossier, loadLetters]);

  const counts = recordCounts({ dossier, letters, notifications });
  const appointments = appointmentRows(dossier);
  const announcements = announcementItems(notifications);
  const profile = dossier?.student;
  const table = {
    appointments: { total: dossierLoading || dossierError ? 0 : appointments.length, noun: 'records' },
    announcements: { total: announcements.length, noun: 'announcements' },
    files: { total: filesLoading || filesError ? 0 : files.length, noun: 'files' },
    letters: { total: 0, noun: 'letters' },
  }[tab];
  const pageCount = Math.max(1, Math.ceil(table.total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paged = <T,>(rows: T[]) => rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div id="student-my-records" className="space-y-8 animate-fade-in text-left font-sans text-xs pb-16">
      <PageHeader
        title="My Profile"
        subtitle="Your profile and every record linked to it, in one place."
        backLabel="Back to Dashboard"
        onBack={() => onNavigate(APP_ROUTES.dashboard)}
      />

      <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-3xs space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="section-label">Profile</h2>
          {profile?.status && <StatusBadge tone={profile.status === 'Active' ? 'success' : 'warning'}>{profile.status}</StatusBadge>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <ProfileField label="Full name" value={currentUser.fullName} />
          <ProfileField label="Matric number" value={currentUser.studentId} />
          <ProfileField label="Email" value={currentUser.email} />
          <ProfileField
            label="Phone"
            value={(
              <span className="inline-flex flex-wrap items-center gap-2">
                <span>{currentUser.phone || 'Not set'}</span>
                <button type="button" onClick={() => onNavigate(APP_ROUTES.settings)} className="back-link">
                  Change in Settings
                </button>
              </span>
            )}
          />
          <ProfileField label="Programme" value={profile?.programme || currentUser.department} />
          <ProfileField label="Intake" value={displaySemester(profile?.intakeSemester)} />
          <ProfileField label="Current semester" value={profile?.projectSemester} />
          <ProfileField label="RP stage" value={profile?.projectStage ? projectStageLabel(profile.projectStage) : undefined} />
          <ProfileField label="Research title" value={profile?.research?.title} />
          <ProfileField label="Supervisor" value={profile?.research?.supervisor} />
        </div>
        <p className="text-xs font-normal leading-5 text-slate-500">
          Your phone number can be changed in Settings. For any other change, please contact the postgraduate office.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Supervisor & Panel" value={counts.appointments} caption="Applications and appointments" icon={Users} tone="blue" />
        <StatCard label="Letters" value={counts.letters} caption="Issued to you" icon={MailOpen} tone="purple" />
        <StatCard label="Announcements" value={counts.announcements} caption="Received" icon={Megaphone} tone="amber" />
        <StatCard label="Files" value={filesLoading || filesError ? '-' : fileCount} caption="Uploaded by you" icon={FolderOpen} tone="slate" />
      </div>

      <SegmentedControl<RecordCategory>
        variant="tabs"
        options={RECORD_CATEGORIES}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setPage(1);
        }}
        labels={TAB_LABELS}
      />

      {tab === 'letters' ? (
        <StudentLetterRequests
          letters={letters}
          loading={lettersLoading}
          error={lettersError}
          onRetry={loadLetters}
          onMessage={showToast}
          onLetterChange={(changed) => setLetters((rows) => rows.map((row) => (row.id === changed.id ? changed : row)))}
        />
      ) : (
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-3xs overflow-hidden">
          <div className="overflow-x-auto">
            {tab === 'files' ? (
              filesLoading ? (
                <LoadingState message="Loading your files…" />
              ) : filesError ? (
                <ErrorState message={filesError} onRetry={() => setFileAttempt(n => n + 1)} />
              ) : (
                <table className="data-table text-xs">
                  <thead>
                    <tr className="data-thead bg-[#f8fafc]">
                      <th className="data-th">File</th>
                      <th className="data-th">Type</th>
                      <th className="data-th">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {files.length === 0 ? (
                      <NoRecords colSpan={3} text="You have not uploaded any files yet." />
                    ) : (
                      files.map((file) => (
                        <tr key={file.id} className="hover:bg-slate-50/50 transition">
                          <td className="data-td">
                            <button
                              type="button"
                              onClick={() => onNavigate(routeForDocument(file.id))}
                              className="font-bold text-slate-800 hover:text-blue-700 text-left cursor-pointer"
                            >
                              {file.title}
                            </button>
                          </td>
                          <td className="data-td">{file.type.label}</td>
                          <td className="data-td whitespace-nowrap">{shownDate(file.uploadedAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )
            ) : tab === 'announcements' ? (
              <table className="data-table text-xs">
                <thead>
                  <tr className="data-thead bg-[#f8fafc]">
                    <th className="data-th">Announcement</th>
                    <th className="data-th">From</th>
                    <th className="data-th">Received</th>
                    <th className="data-th text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {announcements.length === 0 ? (
                    <NoRecords colSpan={4} text="No announcements yet." />
                  ) : (
                    paged(announcements).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/50 transition">
                        <td className="data-td">
                          <button
                            type="button"
                            onClick={() => onNavigate(notificationRoute(item))}
                            className="font-bold text-slate-800 hover:text-blue-700 text-left cursor-pointer"
                          >
                            {item.title}
                          </button>
                        </td>
                        <td className="data-td">{item.service}</td>
                        <td className="data-td whitespace-nowrap">{receivedMoment(item)}</td>
                        <td className="data-td text-right">
                          <StatusBadge tone={item.isUnread ? 'info' : 'neutral'}>{item.isUnread ? 'Unread' : 'Read'}</StatusBadge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : dossierLoading ? (
              <LoadingState message="Loading your records…" />
            ) : dossierError ? (
              <ErrorState message={dossierError} onRetry={loadDossier} />
            ) : (
              <table className="data-table text-xs">
                <thead>
                  <tr className="data-thead bg-[#f8fafc]">
                    <th className="data-th">Type</th>
                    <th className="data-th">Supervisor / Panel Member</th>
                    <th className="data-th">Status</th>
                    <th className="data-th">Date</th>
                    <th className="data-th text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {appointments.length === 0 ? (
                    <NoRecords colSpan={5} text="No appointment records yet." />
                  ) : (
                    paged(appointments).map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/50 transition">
                        <td className="data-td-strong">{row.kind}</td>
                        <td className="data-td">{row.person}</td>
                        <td className="data-td">{row.status}</td>
                        <td className="data-td whitespace-nowrap">{shownDate(row.date)}</td>
                        <td className="data-td text-right">
                          <button
                            type="button"
                            onClick={() => onNavigate(row.kind === 'Panel' ? APP_ROUTES.panelAppointments : APP_ROUTES.supervisorAppointments)}
                            className="back-link"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
           {tab === 'files' && !filesError ? (
            <div className="border-t border-slate-100 px-5 pb-5 pt-4">
              <TablePagination page={filePage} pageCount={Math.max(1, Math.ceil(fileCount / filePageSize))}
                total={fileCount} pageSize={filePageSize} noun="files" onPage={setFilePage} disabled={filesLoading}
                onPageSize={size => { setFilePageSize(size); setFilePage(1); }} />
            </div>
          ) : table.total > 0 && (
            <div className="border-t border-slate-100 px-5 pb-5 pt-4 leading-normal">
              <WorkspacePagination
                showButtons
                page={currentPage}
                pageCount={pageCount}
                total={table.total}
                noun={table.noun}
                onPage={setPage}
                pageSize={pageSize}
                onPageSize={(size) => {
                  setPageSize(workspacePageSize(size));
                  setPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'appointments' && dossier && (
        <ResearchChanges amendments={dossier.researchAmendments ?? []} onNavigate={(route) => onNavigate(route)} />
      )}
    </div>
  );
};
