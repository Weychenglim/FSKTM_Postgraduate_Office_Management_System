/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useState } from 'react';
import { Mail, Pencil } from 'lucide-react';
import type { StudentAccountStatus, StudentRecord } from '../types';
import type { StudentRecordUpdate } from '../services';
import { fieldErrors, getStudentById, sendAccessLink, updateStudent } from '../services';
import { PROGRAMME_OPTIONS } from '../constants/programmes';
import { historyTime } from '../utils/documentDisplay';
import { canonicalSemester, displaySemester, semesterChoices } from '../utils/registrySemesters';
import { shownStatus } from '../utils/registryStatus';
import { programmeName } from '../utils/staffAccounts';
import type { FeedbackTone } from './DecisionFeedback';
import { DialogShell } from './DocumentDialogs';
import { OverflowMenu } from './DocumentParts';
import { StudentStatusCards } from './ParticipantStatusCards';
import { PortalButton, PortalConfirmModal, SegmentedControl } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { SelectMenu } from './SelectMenu';
import { StatusChip, programmeOption } from './StudentChips';
import { StudentProjectStageCard } from './StudentProjectStageCard';
import { StudentRecordLinks } from './StudentRecordLinks';
import { StudentSemestersCard } from './StudentSemestersCard';
import { StudentStatusActions } from './StudentStatusActions';

type Tab = 'overview' | 'semesters' | 'records';
const TABS: readonly Tab[] = ['overview', 'semesters', 'records'];
const TAB_LABELS: Record<Tab, string> = { overview: 'Overview', semesters: 'Semesters', records: 'Linked records' };

type Draft = { name: string; email: string; phone: string; programme: string; programmeReason: string; intakeDate: string; expectedCompletion: string };

const draftOf = (student: StudentRecord): Draft => ({
  name: student.name,
  email: student.email,
  phone: student.phone,
  programme: student.programme,
  programmeReason: '',
  intakeDate: canonicalSemester(student.intakeDate),
  expectedCompletion: canonicalSemester(student.expectedCompletion ?? ''),
});

const changed = (draft: Draft, student: StudentRecord) =>
  draft.name.trim() !== student.name
  || draft.email.trim().toLowerCase() !== student.email.toLowerCase()
  || draft.phone.trim() !== student.phone
  || draft.programme !== student.programme
  || draft.intakeDate !== canonicalSemester(student.intakeDate)
  || draft.expectedCompletion !== canonicalSemester(student.expectedCompletion ?? '');

const Fact: React.FC<{ label: string; empty?: string; children: React.ReactNode }> = ({ label, empty = 'Not given', children }) => (
  <div>
    <dt className="text-[12px] text-slate-500">{label}</dt>
    <dd className="mt-0.5 break-words text-[14px] font-semibold text-slate-800">{children || <span className="font-normal text-slate-400">{empty}</span>}</dd>
  </div>
);

const Line: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-slate-500">{label}</dt>
    <dd className="text-right font-bold text-slate-800">{children}</dd>
  </div>
);

const field = 'flex flex-col gap-1.5 form-label mb-0';

interface StudentRecordPageProps {
  student: StudentRecord;
  readOnly: boolean;
  showProjectStages: boolean;
  onBack: () => void;
  setStudent: React.Dispatch<React.SetStateAction<StudentRecord | null>>;
  onListChanged: () => void;
  notify: (message: string, tone?: FeedbackTone) => void;
}

export const StudentRecordPage: React.FC<StudentRecordPageProps> = ({ student, readOnly, showProjectStages, onBack, setStudent, onListChanged, notify }) => {
  const editTitleId = useId();
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftOf(student));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [accessChange, setAccessChange] = useState<StudentAccountStatus | null>(null);
  const [accessSaving, setAccessSaving] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const status = shownStatus(student);

  // A record opened from the list lacks Expected completion, which only the full record carries.
  useEffect(() => {
    const matric = student.id;
    if (student.expectedCompletionEstimate !== undefined) return undefined;
    let live = true;
    getStudentById(matric)
      .then((row) => {
        if (!live || !row) return;
        setStudent((current) => (current?.id === matric
          ? { ...current, expectedCompletion: row.expectedCompletion ?? '', expectedCompletionEstimate: row.expectedCompletionEstimate ?? '' }
          : current));
      })
      .catch(() => undefined);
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
      .catch(() => undefined);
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
      setProblem(fields.name ?? fields.email ?? fields.phone ?? fields.programmeReason ?? fields.intakeDate ?? fields.expectedCompletion ?? (err instanceof Error ? err.message : 'Could not save the details.'));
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
      {status === 'Graduated' && student.senateDate && (
        <p className="text-[13px] text-slate-600">
          Senate decision: {new Date(`${student.senateDate}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      )}
      {status === 'Terminated' && student.exitReasonLabel && <p className="text-[13px] text-slate-600">{student.exitReasonLabel}</p>}
    </>
  );

  return (
    <RecordPage
      title={student.name}
      subtitle={[student.id, programmeName(student.programme)].filter(Boolean).join(' · ')}
      backLabel="Back to Student Registry"
      onBack={onBack}
      dirty={editing && changed(draft, student)}
      busy={saving || accessSaving}
      actions={readOnly ? undefined : (
        <div className="flex items-center gap-2">
          <PortalButton icon={Pencil} onClick={openEditor}>Edit details</PortalButton>
          <OverflowMenu label="More account actions" actions={menu} />
        </div>
      )}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <SegmentedControl<Tab> variant="tabs" options={TABS} value={tab} onChange={setTab} labels={TAB_LABELS} />
          <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="space-y-5">
            {tab === 'overview' && (
              <>
                <section aria-label="Details" className="app-card space-y-4 p-5">
                  <h2 className="section-label">Details</h2>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <Fact label="Programme">{programmeName(student.programme)}</Fact>
                    <Fact label="Intake" empty="Not recorded">{displaySemester(student.intakeDate)}</Fact>
                    <Fact label="Current semester" empty="Not recorded">{displaySemester(student.semester)}</Fact>
                    <Fact label="Expected completion" empty="Not recorded">{expected}</Fact>
                    <Fact label="Supervisor" empty="Not assigned">
                      {student.supervisor && (
                        <>
                          {student.supervisor}
                          {student.supervisorStaffNo && <span className="ml-1.5 font-mono text-[12px] font-semibold text-slate-500">{student.supervisorStaffNo}</span>}
                        </>
                      )}
                    </Fact>
                    <Fact label="Phone">{student.phone}</Fact>
                    <Fact label="Email"><span className="break-all">{student.email}</span></Fact>
                  </dl>
                </section>
                {showProjectStages && <StudentProjectStageCard key={`stage:${student.id}`} matric={student.id} />}
                <StudentSemestersCard
                  key={`semester-summary:${student.id}:${status}`}
                  matric={student.id}
                  readOnly={readOnly}
                  onChanged={refresh}
                  summary
                  onViewAll={() => setTab('semesters')}
                />
              </>
            )}
            {tab === 'semesters' && (
              <StudentSemestersCard key={`semesters:${student.id}:${status}`} matric={student.id} readOnly={readOnly} onChanged={refresh} />
            )}
            {tab === 'records' && <StudentRecordLinks matric={student.id} />}
          </div>
        </div>

        <aside aria-label="Status and access" className="space-y-5">
          {readOnly ? (
            <section aria-label="Status" className="app-card space-y-3 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="section-label">Status</h2>
                <StatusChip status={status} />
              </div>
              {statusNotes}
            </section>
          ) : (
            <StudentStatusCards
              key={`status:${student.id}`}
              matric={student.id}
              version={`${student.academicStatus}:${status}`}
              badge={<StatusChip status={status} />}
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
              />
            </StudentStatusCards>
          )}

          <section aria-label="Access" className="app-card space-y-4 p-5">
            <h2 className="section-label">Access</h2>
            <dl className="space-y-2 text-[13px]">
              <Line label="Account">{student.accountStatus === 'Verified' ? 'Active' : 'Deactivated'}</Line>
              <Line label="Activated">{student.activated === false ? 'Not yet' : 'Yes'}</Line>
              <Line label="Last signed in">{student.lastLogin ? historyTime(student.lastLogin) : 'Never'}</Line>
            </dl>
            {!readOnly && student.accountStatus === 'Verified' && (
              <>
                <PortalButton variant="primary" icon={Mail} fullWidth isLoading={sendingLink} onClick={() => void sendLink()}>
                  {student.activated === false ? 'Send activation email' : 'Send password reset link'}
                </PortalButton>
                {student.activated !== false && <p className="text-[12px] leading-relaxed text-slate-500">The link lasts 30 minutes.</p>}
              </>
            )}
            {!readOnly && student.accountStatus === 'Suspended' && (
              <>
                <p className="text-[13px] text-slate-700">This account is deactivated. {student.name} can't sign in.</p>
                <PortalButton variant="primary" fullWidth onClick={() => setAccessChange('Verified')}>Reactivate account</PortalButton>
              </>
            )}
          </section>
        </aside>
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
                <SelectMenu
                  aria-label="Intake"
                  placeholder="Not recorded"
                  value={draft.intakeDate}
                  options={[{ value: '', label: 'Not recorded' }, ...semesterChoices({ keep: draft.intakeDate })]}
                  onChange={(intakeDate) => edit({ intakeDate })}
                  disabled={saving}
                />
              </label>
              <label className={field}>
                Expected completion
                <SelectMenu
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
