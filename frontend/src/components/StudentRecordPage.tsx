/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Mail, Pencil } from 'lucide-react';
import type { StudentAccountStatus, StudentProgressDossier, StudentRecord } from '../types';
import type { StudentRecordUpdate } from '../services';
import { fieldErrors, getStudentById, getStudentProgressDossier, sendAccessLink, updateStudent } from '../services';
import { ApiError } from '../services/apiClient';
import { PROGRAMME_OPTIONS } from '../constants/programmes';
import { historyTime } from '../utils/documentDisplay';
import { canonicalSemester, displaySemester, intakeChoices, semesterChoices } from '../utils/registrySemesters';
import { shownStatus } from '../utils/registryStatus';
import { IDENTITY_OPTIONS, identityChanged, identityNumberLabel, switchIdentityType, type StudentIdentity } from '../utils/studentIdentity';
import { programmeName } from '../utils/staffAccounts';
import { projectStageLabel } from './AttentionProjectStage';
import type { FeedbackTone } from './DecisionFeedback';
import { DialogShell } from './DocumentDialogs';
import { OverflowMenu } from './DocumentParts';
import { StudentStatusCards } from './ParticipantStatusCards';
import { PortalButton, PortalConfirmModal, SegmentedControl } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { SelectMenu } from './SelectMenu';
import { LoadingState } from './StateViews';
import { StatusChip, programmeOption } from './StudentChips';
import { StudentMarksTab } from './StudentMarksTab';
import { StudentMilestones } from './StudentMilestones';
import { StudentProjectStageCard } from './StudentProjectStageCard';
import { StudentRecordLinks } from './StudentRecordLinks';
import { StudentSemestersCard } from './StudentSemestersCard';
import { StudentStatusActions } from './StudentStatusActions';
import { StudentSupervisionTab } from './StudentSupervisionTab';

type Tab = 'overview' | 'supervision' | 'marks' | 'documents';
const TABS: readonly Tab[] = ['overview', 'supervision', 'marks', 'documents'];
const TAB_LABELS: Record<Tab, string> = {
  overview: 'Overview',
  supervision: 'Supervisor & Panel',
  marks: 'Marks',
  documents: 'Documents',
};

type Progress =
  | { state: 'loading' }
  | { state: 'ready'; dossier: StudentProgressDossier }
  | { state: 'none' }
  | { state: 'failed' };

const panelNames = (dossier: StudentProgressDossier | null) => {
  if (!dossier?.panel) return undefined;
  const records = dossier.panel.records;
  const active = records.filter(record => record.appointment?.status === 'ACTIVE').map(record => record.appointment!.panelMember);
  if (active.length) return active.join(', ');
  const pending = records.filter(record => record.waitingOn && record.recommendedMember).map(record => record.recommendedMember);
  return pending.length ? `${pending.join(', ')} (pending approval)` : null;
};

type Draft = StudentIdentity & { address: string; name: string; email: string; phone: string; programme: string; programmeReason: string; intakeDate: string; expectedCompletion: string };

const identityOf = (student: StudentRecord): StudentIdentity => ({
  identityType: student.identityType ?? '',
  identityNumber: student.identityNumber ?? '',
});

const draftOf = (student: StudentRecord): Draft => ({
  name: student.name,
  email: student.email,
  phone: student.phone,
  programme: student.programme,
  programmeReason: '',
  intakeDate: canonicalSemester(student.intakeDate),
  expectedCompletion: canonicalSemester(student.expectedCompletion ?? ''),
  ...identityOf(student),
  address: student.address ?? '',
});

const changed = (draft: Draft, student: StudentRecord) =>
  draft.name.trim() !== student.name
  || draft.email.trim().toLowerCase() !== student.email.toLowerCase()
  || draft.phone.trim() !== student.phone
  || draft.programme !== student.programme
  || draft.intakeDate !== canonicalSemester(student.intakeDate)
  || draft.expectedCompletion !== canonicalSemester(student.expectedCompletion ?? '')
  || identityChanged(draft, identityOf(student))
  || draft.address.trim() !== (student.address ?? '');

const Fact: React.FC<{ label: string; empty?: string; wide?: boolean; children: React.ReactNode }> = ({ label, empty = 'Not given', wide = false, children }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-[12px] text-slate-500">{label}</dt>
    <dd className="mt-0.5 break-words text-[14px] font-semibold text-slate-800">{children || <span className="font-normal text-slate-400">{empty}</span>}</dd>
  </div>
);

const field = 'flex flex-col gap-1.5 form-label mb-0';

const Pending = () => <span aria-hidden="true" className="inline-block h-4 w-44 max-w-full animate-pulse rounded bg-slate-200 align-middle" />;

/** Shown while a record opened by link loads: the back link only, and a spinner if it takes a while. */
export const StudentRecordLoading: React.FC<{ backLabel: string; onBack: () => void }> = ({ backLabel, onBack }) => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 800);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <RecordPage title="Student Record" headerClassName="[&_h1]:sr-only" backLabel={backLabel} onBack={onBack}>
      {slow ? <LoadingState message="Loading the student record…" /> : null}
    </RecordPage>
  );
};

interface StudentRecordPageProps {
  student: StudentRecord;
  readOnly: boolean;
  showProjectStages: boolean;
  backLabel?: string;
  onBack: () => void;
  setStudent: React.Dispatch<React.SetStateAction<StudentRecord | null>>;
  onListChanged: () => void;
  notify: (message: string, tone?: FeedbackTone) => void;
}

export const StudentRecordPage: React.FC<StudentRecordPageProps> = ({ student, readOnly, showProjectStages, backLabel = 'Back to Student Registry', onBack, setStudent, onListChanged, notify }) => {
  const editTitleId = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [progress, setProgress] = useState<Progress>({ state: 'loading' });
  const [progressAttempt, setProgressAttempt] = useState(0);
  const [progressSettled, setProgressSettled] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftOf(student));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [accessChange, setAccessChange] = useState<StudentAccountStatus | null>(null);
  const [accessSaving, setAccessSaving] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const status = shownStatus(student);
  const office = !readOnly;
  const detailsPending = student.expectedCompletionEstimate === undefined;

  useEffect(() => {
    let live = true;
    setProgress((current) => (current.state === 'ready' ? current : { state: 'loading' }));
    getStudentProgressDossier(student.id)
      .then((dossier) => { if (live) setProgress({ state: 'ready', dossier }); })
      .catch((reason) => {
        if (live) setProgress(reason instanceof ApiError && (reason.status === 404 || reason.status === 403) ? { state: 'none' } : { state: 'failed' });
      })
      .finally(() => { if (live) setProgressSettled(true); });
    return () => {
      live = false;
    };
  }, [student.id, status, progressAttempt]);

  const dossier = progress.state === 'ready' ? progress.dossier : null;
  const pending = progress.state === 'loading';
  // Rows filled from the progress data keep their place while it loads, so nothing jumps.
  const showStage = !showProjectStages && (pending || dossier !== null);
  const showResearch = pending || dossier !== null;
  const showPanel = pending ? office || showProjectStages : Boolean(dossier?.panel);
  const stage = dossier?.student.projectStage ?? null;
  const sections = dossier?.visibleSections ?? [];
  const tabs = TABS.filter((option) => {
    if (option === 'supervision') {
      return progress.state === 'ready' ? sections.includes('SUPERVISOR') || sections.includes('PANEL') : progress.state !== 'none';
    }
    if (option === 'marks') return progress.state === 'ready' ? sections.includes('MARKS') : progress.state === 'loading' && office;
    return true;
  });
  const requested = searchParams.get('tab');
  const tab: Tab = tabs.find((option) => option === requested) ?? 'overview';
  const selectTab = (next: Tab) => setSearchParams((params) => {
    const updated = new URLSearchParams(params);
    if (next === 'overview') updated.delete('tab');
    else updated.set('tab', next);
    return updated;
  }, { replace: true, state: location.state });

  const openRoute = (route: string) => navigate(route, { state: {
    studentRecordReturn: location.state?.studentRecordReturn,
    recordReturn: { path: location.pathname + location.search, label: 'Student Record', historyIndex: window.history.state?.idx },
  } });

  const progressMessage = progress.state === 'failed' ? (
    <p className="app-card p-5 text-[13px] font-semibold text-rose-700">
      This information could not be loaded.{' '}
      <button type="button" className="font-bold text-blue-700 hover:text-blue-900" onClick={() => setProgressAttempt((count) => count + 1)}>Try again</button>
    </p>
  ) : <p className="app-card p-5 text-[13px] font-semibold text-slate-500">Loading...</p>;

  // A record opened from the list lacks Expected completion, identity and address, which only the full record carries.
  useEffect(() => {
    const matric = student.id;
    if (student.expectedCompletionEstimate !== undefined) return undefined;
    let live = true;
    getStudentById(matric)
      .then((row) => {
        if (!live || !row) return;
        setStudent((current) => (current?.id === matric
          ? { ...current, expectedCompletion: row.expectedCompletion ?? '', expectedCompletionEstimate: row.expectedCompletionEstimate ?? '', identityType: row.identityType, identityNumber: row.identityNumber, address: row.address }
          : current));
      })
      .catch(() => live && notify('Some details could not be loaded. Open the record again.', 'danger'));
    return () => {
      live = false;
    };
  }, [student.id, student.expectedCompletionEstimate, setStudent]);

  // Semesters decide the current semester, so the record is read again after a change.
  const refresh = () => {
    const matric = student.id;
    getStudentById(matric)
      .then((updated) => {
        if (updated) setStudent((current) => (current?.id === matric ? updated : current));
      })
      .catch(() => notify('Saved, but the record could not be refreshed. Open it again to see the changes.', 'danger'));
    onListChanged();
  };

  const edit = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setProblem(null);
  };

  const openEditor = () => {
    setDraft(draftOf(student));
    setProblem(null);
    setEditing(true);
  };

  const closeEditor = () => {
    if (!saving) setEditing(false);
  };

  // Only fields that actually changed are sent, so an untouched value (for
  // example a semester shown from the intake) is never written back.
  const save = async () => {
    const changes: StudentRecordUpdate = {};
    if (draft.name.trim() !== student.name) changes.name = draft.name.trim();
    if (draft.email.trim().toLowerCase() !== student.email.toLowerCase()) changes.email = draft.email.trim();
    if (draft.phone.trim() !== student.phone) changes.phone = draft.phone.trim();
    if (draft.programme !== student.programme) {
      changes.programme = draft.programme;
      if (student.hasResearchProfile) {
        if (!draft.programmeReason.trim()) {
          setProblem('Give a reason for the correction.');
          return;
        }
        changes.programmeReason = draft.programmeReason.trim();
      }
    }
    if (draft.intakeDate !== canonicalSemester(student.intakeDate)) changes.intakeDate = draft.intakeDate;
    if (draft.expectedCompletion !== canonicalSemester(student.expectedCompletion ?? '')) changes.expectedCompletion = draft.expectedCompletion;
    if (identityChanged(draft, identityOf(student))) {
      changes.identityType = draft.identityType;
      changes.identityNumber = draft.identityNumber.trim();
    }
    if (draft.address.trim() !== (student.address ?? '')) changes.address = draft.address.trim();
    if (Object.keys(changes).length === 0) {
      setProblem('Nothing has changed yet.');
      return;
    }
    setSaving(true);
    setProblem(null);
    try {
      const { oldAddressTold, ...updated } = await updateStudent(student.id, changes);
      setStudent(updated);
      setEditing(false);
      onListChanged();
      notify(
        !changes.email
          ? `Saved ${updated.name}'s details.`
          : oldAddressTold === null
            ? 'Saved. The earlier activation link no longer works, so send the activation link to the new address.'
            : oldAddressTold
              ? 'Saved. A notice was sent to the old email address.'
              : 'Saved, but the email to the old address could not be sent.',
      );
    } catch (err) {
      const fields = fieldErrors(err);
      setProblem(fields.name ?? fields.email ?? fields.phone ?? fields.identityType ?? fields.identityNumber ?? fields.address ?? fields.programmeReason ?? fields.intakeDate ?? fields.expectedCompletion ?? (err instanceof Error ? err.message : 'Could not save the details.'));
    } finally {
      setSaving(false);
    }
  };

  const changeAccess = async () => {
    if (!accessChange) return;
    const target = accessChange;
    setAccessSaving(true);
    try {
      const updated = await updateStudent(student.id, { accountStatus: target });
      setStudent(updated);
      onListChanged();
      notify(
        target === 'Suspended'
          ? `Account deactivated. ${student.name} can no longer sign in.`
          : `Account reactivated. ${student.name} can sign in again.`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update this account.', 'danger');
    } finally {
      setAccessSaving(false);
      setAccessChange(null);
    }
  };

  const sendLink = async () => {
    setSendingLink(true);
    try {
      const result = await sendAccessLink(student.id);
      const link = result.kind === 'activation' ? 'Activation link' : 'Password reset link';
      notify(
        result.sent ? `${link} emailed to ${student.email}.` : `${link} could not be sent. Try again later.`,
        result.sent ? 'success' : 'danger',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send the access link.', 'danger');
    } finally {
      setSendingLink(false);
    }
  };

  const menu = !readOnly && student.accountStatus === 'Verified'
    ? [{ label: 'Deactivate account', danger: true, onSelect: () => setAccessChange('Suspended') }]
    : [];

  const expected = student.expectedCompletion
    ? displaySemester(student.expectedCompletion)
    : student.expectedCompletionEstimate
      ? <>{displaySemester(student.expectedCompletionEstimate)} <span className="text-[12px] font-normal text-slate-500">(estimated)</span></>
      : null;

  const statusNotes = (
    <>
      {status === 'Terminated' && student.exitReasonLabel && <p className="text-[13px] text-slate-600">{student.exitReasonLabel}</p>}
    </>
  );

  const statusChip = <span className="-my-[3px]"><StatusChip status={status} /></span>;

  const accessFacts = (
    <dl className="space-y-4">
      <Fact label="Account">{student.accountStatus === 'Verified' ? 'Active' : 'Deactivated'}</Fact>
      <Fact label="Activated">{student.activated === false ? 'Not yet' : 'Yes'}</Fact>
      <Fact label="Last signed in">{student.lastLogin ? historyTime(student.lastLogin) : 'Never'}</Fact>
    </dl>
  );

  // What a lecturer may see depends on how they relate to the student, so their first view waits for it.
  if (!progressSettled && !office && !showProjectStages) {
    return <StudentRecordLoading backLabel={backLabel} onBack={onBack} />;
  }

  return (
    <RecordPage
      title={student.name}
      subtitle={[student.id, programmeName(student.programme)].filter(Boolean).join(' · ')}
      backLabel={backLabel}
      onBack={onBack}
      dirty={editing && changed(draft, student)}
      busy={saving || accessSaving}
      actions={readOnly ? undefined : (
        <div className="flex items-center gap-2">
          <PortalButton icon={Pencil} disabled={student.expectedCompletionEstimate === undefined} onClick={openEditor}>Edit details</PortalButton>
          <OverflowMenu label="More account actions" actions={menu} />
        </div>
      )}
    >
      <div className="space-y-5">
        <div className="hidden sm:block">
          <SegmentedControl<Tab> variant="tabs" options={tabs} value={tab} onChange={selectTab} labels={TAB_LABELS} />
        </div>
        <div className="sm:hidden">
          <SelectMenu<Tab>
            aria-label="Section"
            value={tab}
            options={tabs.map((option) => ({ value: option, label: TAB_LABELS[option] }))}
            onChange={selectTab}
          />
        </div>
        <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="space-y-5">
          {tab === 'overview' && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-5">
                <section aria-label="Details" className="app-card space-y-4 p-5">
                  <h2 className="section-label">Details</h2>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <Fact label="Programme" wide>{programmeName(student.programme)}</Fact>
                    <Fact label="Intake" empty="Not recorded">{displaySemester(student.intakeDate)}</Fact>
                    <Fact label="Expected completion" empty="Not recorded">
                      {expected ?? (student.expectedCompletionEstimate === undefined ? <Pending /> : null)}
                    </Fact>
                    <Fact label="Current semester" empty="Not recorded" wide={!showStage}>{displaySemester(student.semester)}</Fact>
                    {showStage && <Fact label="RP stage" empty="Not recorded">{pending ? <Pending /> : stage && projectStageLabel(stage)}</Fact>}
                    {showResearch && <Fact label="Research title" empty="Not recorded" wide>{pending ? <Pending /> : dossier?.student.research?.title}</Fact>}
                    <Fact label="Supervisor" empty="Not assigned">
                      {student.supervisor && (
                        <>
                          {student.supervisor}
                          {student.supervisorStaffNo && <span className="ml-1.5 font-mono text-[12px] font-semibold text-slate-500">{student.supervisorStaffNo}</span>}
                        </>
                      )}
                    </Fact>
                    {showPanel && <Fact label="Panel" empty="Not assigned">{pending ? <Pending /> : panelNames(dossier)}</Fact>}
                    <Fact label="Phone">{student.phone}</Fact>
                    <Fact label="Email"><span className="break-all">{student.email}</span></Fact>
                    {office && <Fact label={identityNumberLabel(student.identityType ?? '')} empty="Not recorded" wide>{detailsPending ? <Pending /> : student.identityNumber}</Fact>}
                    {office && <Fact label="Address" empty="Not recorded" wide>{detailsPending ? <Pending /> : student.address && <span className="whitespace-pre-wrap">{student.address}</span>}</Fact>}
                  </dl>
                </section>
                {showProjectStages && <StudentProjectStageCard key={`stage:${student.id}`} matric={student.id} />}
                <StudentSemestersCard key={`semesters:${student.id}:${status}`} matric={student.id} readOnly={readOnly} onChanged={refresh} />
                {dossier?.timeline && dossier.timeline.entries.length > 0 && <StudentMilestones timeline={dossier.timeline} office={office} />}
              </div>

              <aside aria-label="Status and access" className="space-y-5">
                {readOnly ? (
                  <section aria-label="Status" className="app-card space-y-4 p-5">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="section-label">Status</h2>
                      {statusChip}
                    </div>
                    {statusNotes}
                    {accessFacts}
                  </section>
                ) : (
                  <>
                    <StudentStatusCards
                      key={`status:${student.id}`}
                      matric={student.id}
                      version={`${student.academicStatus}:${status}`}
                      badge={statusChip}
                      notes={statusNotes}
                      onChanged={message => notify(message)}
                    >
                      <StudentStatusActions
                        key={`actions:${student.id}`}
                        student={student}
                        onChanged={(updated, message) => {
                          setStudent(updated);
                          onListChanged();
                          notify(message);
                        }}
                        onGraduated={(message) => {
                          setStudent((current) => (current ? { ...current, displayStatus: 'Graduated' } : current));
                          refresh();
                          notify(message);
                        }}
                      />
                    </StudentStatusCards>

                    <section aria-label="Access" className="app-card space-y-4 p-5">
                      <h2 className="section-label">Access</h2>
                      {accessFacts}
                      {student.accountStatus === 'Verified' && (
                        <>
                          <PortalButton variant="primary" icon={Mail} fullWidth isLoading={sendingLink} onClick={() => void sendLink()}>
                            {student.activated === false ? 'Send activation email' : 'Send password reset link'}
                          </PortalButton>
                          {student.activated !== false && <p className="text-[12px] leading-relaxed text-slate-500">The link lasts 30 minutes.</p>}
                        </>
                      )}
                      {student.accountStatus === 'Suspended' && (
                        <>
                          <p className="text-[13px] text-slate-700">This account is deactivated. {student.name} can't sign in.</p>
                          <PortalButton variant="primary" fullWidth onClick={() => setAccessChange('Verified')}>Reactivate account</PortalButton>
                        </>
                      )}
                    </section>
                  </>
                )}
              </aside>
            </div>
          )}
          {tab === 'supervision' && (dossier ? <StudentSupervisionTab dossier={dossier} office={office} onNavigate={openRoute} /> : progressMessage)}
          {tab === 'marks' && (dossier?.marks ? <StudentMarksTab marks={dossier.marks} office={office} onNavigate={openRoute} /> : progressMessage)}
          {tab === 'documents' && <StudentRecordLinks matric={student.id} />}
        </div>
      </div>

      {!readOnly && (
        <>
          <DialogShell
            title="Edit details"
            titleId={editTitleId}
            wide
            isOpen={editing}
            busy={saving}
            onClose={closeEditor}
            footer={<>
              <PortalButton onClick={closeEditor} disabled={saving}>Cancel</PortalButton>
              <PortalButton variant="primary" isLoading={saving} onClick={() => void save()}>Save</PortalButton>
            </>}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={field}>
                Full name
                <input type="text" className="form-control form-control-md" value={draft.name} disabled={saving} maxLength={255} onChange={(e) => edit({ name: e.target.value })} />
              </label>
              <label className={field}>
                Phone
                <input type="tel" className="form-control form-control-md" value={draft.phone} disabled={saving} maxLength={32} placeholder="e.g. 012-3456789" onChange={(e) => edit({ phone: e.target.value })} />
              </label>
              <label className={`${field} sm:col-span-2`}>
                Email (used to sign in)
                <input type="email" className="form-control form-control-md" value={draft.email} disabled={saving} maxLength={254} onChange={(e) => edit({ email: e.target.value })} />
              </label>
              <label className={field}>
                Identity type
                <SelectMenu
                  aria-label="Identity type"
                  value={draft.identityType}
                  options={IDENTITY_OPTIONS}
                  onChange={(type) => edit(switchIdentityType(type, identityOf(student)))}
                  disabled={saving}
                />
              </label>
              <label className={field}>
                {identityNumberLabel(draft.identityType)}
                <input type="text" autoComplete="off" className="form-control form-control-md" value={draft.identityNumber} disabled={saving || !draft.identityType} maxLength={32} onChange={(e) => edit({ identityNumber: e.target.value })} />
              </label>
              <label className={`${field} sm:col-span-2`}>
                Address
                <textarea autoComplete="off" className="form-control form-control-md resize-none" value={draft.address} disabled={saving} rows={2} maxLength={2000} onChange={(e) => edit({ address: e.target.value })} />
              </label>
              <label className={`${field} sm:col-span-2`}>
                Programme
                <SelectMenu
                  value={draft.programme}
                  options={[
                    // A record can still hold a programme from before the approved list.
                    ...((PROGRAMME_OPTIONS as readonly string[]).includes(draft.programme)
                      ? []
                      : [programmeOption(draft.programme, draft.programme ? 'Not on the approved list' : undefined)]),
                    ...PROGRAMME_OPTIONS.map((programme) => programmeOption(programme)),
                  ]}
                  onChange={(programme) => edit({ programme })}
                  disabled={saving}
                  aria-label="Programme"
                />
              </label>
              <label className={field}>
                Intake
                <SelectMenu semesterMenu
                  aria-label="Intake"
                  placeholder="Not recorded"
                  value={draft.intakeDate}
                  options={[{ value: '', label: 'Not recorded' }, ...intakeChoices({ keep: canonicalSemester(student.intakeDate) })]}
                  onChange={(intakeDate) => edit({ intakeDate })}
                  disabled={saving}
                />
              </label>
              <label className={field}>
                Expected completion
                <SelectMenu semesterMenu
                  aria-label="Expected completion"
                  placeholder="Estimated"
                  value={draft.expectedCompletion}
                  options={[
                    { value: '', label: student.expectedCompletionEstimate ? `Estimated: ${displaySemester(student.expectedCompletionEstimate)}` : 'Not recorded' },
                    ...semesterChoices({ keep: draft.expectedCompletion, now: new Date(new Date().getFullYear() + 4, 0, 1) }),
                  ]}
                  onChange={(expectedCompletion) => edit({ expectedCompletion })}
                  disabled={saving}
                />
              </label>
            </div>
            {draft.programme !== student.programme && (
              <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-[12.5px] font-semibold text-amber-900">
                  Only fix a programme entered by mistake. A student who wants to change programme must withdraw and apply again.
                </p>
                {student.hasResearchProfile && (
                  <textarea
                    aria-label="Reason for the correction"
                    value={draft.programmeReason}
                    onChange={(e) => edit({ programmeReason: e.target.value })}
                    disabled={saving}
                    rows={2}
                    maxLength={1000}
                    placeholder="Reason for the correction (required)"
                    className="form-control form-control-md resize-none"
                  />
                )}
              </div>
            )}
            {problem && <p role="alert" className="text-[13px] font-semibold text-rose-700">{problem}</p>}
          </DialogShell>

          <PortalConfirmModal
            isOpen={accessChange !== null}
            title={accessChange === 'Suspended' ? 'Deactivate this account?' : 'Reactivate this account?'}
            message={
              accessChange === 'Suspended'
                ? `${student.name} is signed out and can't sign in until the account is reactivated. Their records are kept.`
                : `${student.name} can sign in again with their own password.`
            }
            confirmLabel={accessChange === 'Suspended' ? 'Deactivate account' : 'Reactivate account'}
            tone={accessChange === 'Suspended' ? 'danger' : 'info'}
            isLoading={accessSaving}
            onConfirm={() => void changeAccess()}
            onCancel={() => setAccessChange(null)}
          />
        </>
      )}
    </RecordPage>
  );
};
