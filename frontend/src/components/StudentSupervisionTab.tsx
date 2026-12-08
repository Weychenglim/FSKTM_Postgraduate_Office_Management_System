import React from 'react';
import type {
  PanelDossierRecord,
  StudentProgressDossier,
  SupervisorDossierRecord,
} from '../types';
import type { ResearchAmendment } from '../services/researchAmendmentsApi';
import { routeForSupervisorSupervisee } from '../constants/routes';
import { formatMalaysiaDate } from '../utils/malaysiaDateTime';
import { formatProgressStatus, resolveStudentProgressRecordRoute } from '../utils/studentProgress';
import { researchChangedFieldsLabel } from './RequestedChangesComparison';
import { EmptyState } from './StateViews';
import { PortalButton, PortalCard, StatusBadge } from './PortalPrimitives';
import { AuditTrail, RecordAction, RecordDisclosure, dateText, statusTone } from './StudentProgressParts';

type AppointmentRecord = SupervisorDossierRecord | PanelDossierRecord;

const SupervisorRecord: React.FC<{
  record: SupervisorDossierRecord;
  office: boolean;
  onNavigate: (route: string) => void;
}> = ({ record, office, onNavigate }) => (
  <PortalCard padding="md">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={statusTone(record.status)}>{formatProgressStatus(record.status)}</StatusBadge>
        </div>
        <h3 className="section-label mt-3">{record.researchTitle}</h3>
        <p className="card-description mt-1">
          {record.appointment?.status === 'ACTIVE'
            ? `Appointed supervisor: ${record.appointment.supervisor}`
            : `Proposed supervisor: ${record.proposedSupervisor}`}
        </p>
        <p className="card-description mt-1">
          Research area: {record.researchArea || 'Not recorded'}
        </p>
      </div>
      <RecordAction target={record} office={office} onNavigate={onNavigate} label={office ? 'Open Supervisor record' : undefined} />
    </div>
    <div className="card-description mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <p><span className="card-label">Submitted:</span> {dateText(record.submittedAt)}</p>
      <p><span className="card-label">Waiting:</span> {record.waitingDays === null ? 'Not waiting' : `${record.waitingDays} days`}</p>
      <p><span className="card-label">Appointment:</span> {record.appointment ? dateText(record.appointment.appointmentDate) : 'Not appointed'}</p>
    </div>
    {(record.rejectionReason || record.cancellationReason) && (
      <p className="card-description mt-4 border-l-2 border-rose-300 pl-3 text-rose-700">
        {record.rejectionReason || record.cancellationReason}
      </p>
    )}
    {record.appointment?.endReason && (
      <p className="card-description mt-4 border-l-2 border-slate-300 pl-3">
        {formatProgressStatus(record.appointment.endOutcome || 'ENDED')}: {record.appointment.endReason}
      </p>
    )}
    <AuditTrail events={record.workflow} collapsible={office} />
    <AuditTrail events={record.appointment?.lifecycle} collapsible={office} label={office ? 'Appointment history' : undefined} />
  </PortalCard>
);

const PanelRecord: React.FC<{
  record: PanelDossierRecord;
  office: boolean;
  onNavigate: (route: string) => void;
}> = ({ record, office, onNavigate }) => (
  <PortalCard padding="md">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={statusTone(record.status)}>{formatProgressStatus(record.status)}</StatusBadge>
        </div>
        <p className="card-description mt-3">
          {record.appointment
            ? `Appointed panel member: ${record.appointment.panelMember}`
            : record.recommendedMember
            ? `Recommended member: ${record.recommendedMember}`
            : 'Panel appointment is being processed by the faculty.'}
        </p>
      </div>
      {(record.recordId || (office && record.appointment?.appointmentId)) && <RecordAction target={record} office={office} onNavigate={onNavigate} label={office ? 'Open Panel record' : undefined} />}
    </div>
    <div className="card-description mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <p><span className="card-label">Submitted:</span> {dateText(record.submittedAt)}</p>
      <p><span className="card-label">Waiting:</span> {record.waitingDays === null ? 'Not waiting' : `${record.waitingDays} days`}</p>
      <p><span className="card-label">Decision:</span> {dateText(record.coordinatorDecisionAt || record.panelDecisionAt || record.decisionAt)}</p>
    </div>
    {(record.rejectionReason || record.cancellationReason) && (
      <p className="card-description mt-4 border-l-2 border-rose-300 pl-3 text-rose-700">
        {record.rejectionReason || record.cancellationReason}
      </p>
    )}
    {record.appointment?.endReason && (
      <p className="card-description mt-4 border-l-2 border-slate-300 pl-3">
        {formatProgressStatus(record.appointment.endOutcome || 'ENDED')}: {record.appointment.endReason}
      </p>
    )}
    <AuditTrail events={record.workflow} collapsible={office} />
    <AuditTrail events={record.appointment?.lifecycle} collapsible={office} label={office ? 'Appointment history' : undefined} />
  </PortalCard>
);

function latestLifecycleTime(record: AppointmentRecord) {
  const dates = [
    record.submittedAt,
    record.cancelledAt,
    record.coordinatorDecisionAt,
    'supervisorDecisionAt' in record ? record.supervisorDecisionAt : record.panelDecisionAt,
    record.appointment?.appointmentDate,
    record.appointment?.endedAt,
    ...(record.workflow?.map(event => event.createdAt) ?? []),
    ...(record.appointment?.lifecycle?.map(event => event.createdAt) ?? []),
  ];
  return Math.max(0, ...dates.map(date => Date.parse(date ?? '') || 0));
}

function StaffAppointmentLifecycle<T extends AppointmentRecord>({
  records, appointmentLabel, pendingLabel, renderRecord,
}: {
  records: T[];
  appointmentLabel: string;
  pendingLabel: string;
  renderRecord: (record: T) => React.ReactNode;
}) {
  const active: T[] = [];
  const pending: T[] = [];
  const history: T[] = [];
  for (const record of records) {
    if (record.appointment?.status === 'ACTIVE') active.push(record);
    else if (record.waitingOn) pending.push(record);
    else history.push(record);
  }
  history.sort((left, right) => latestLifecycleTime(right) - latestLifecycleTime(left));

  return <>
    {active.length > 0 && <div className="space-y-3">
      <h3 className="card-value">{appointmentLabel}</h3>
      {active.map(renderRecord)}
    </div>}
    {pending.length > 0 && <div className="space-y-3">
      <h3 className="card-value">{pendingLabel}</h3>
      {pending.map(renderRecord)}
    </div>}
    {history.length > 0 && <details className="rounded-lg border border-slate-200 bg-white p-4">
      <summary className="card-value cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-blue-600">History ({history.length})</summary>
      <div className="mt-4 space-y-3">{history.map(renderRecord)}</div>
    </details>}
  </>;
}

/** Research changes on a student's supervision, newest first, each with its request record. */
export function ResearchChanges({ amendments, onNavigate }: { amendments: ResearchAmendment[]; onNavigate: (route: string) => void }) {
  const research = amendments.filter(record => record.kind === 'RESEARCH');
  if (research.length === 0) return null;
  return <PortalCard padding="md">
    <h2 className="section-label">Research amendments</h2>
    <ul className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
      {research.map(row => {
        const changedFields = researchChangedFieldsLabel(row.before, row.after);
        const titleChanged = row.before.title !== row.after.title;
        return <li key={row.id} className="space-y-3 py-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 className="card-value">{changedFields ? `${changedFields} change` : 'Research change'}</h3>
            <StatusBadge tone={statusTone(row.status)}>{row.stageLabel}</StatusBadge>
            <time className="card-description" dateTime={row.updatedAt}>{formatMalaysiaDate(row.updatedAt)}</time>
          </div>
          <div className="space-y-1 [overflow-wrap:anywhere]">
            {titleChanged && row.before.title && <p className="card-description"><span className="card-label">Previous title</span> {row.before.title}</p>}
            {row.after.title && <p className="card-description">{titleChanged && <span className="card-label">Proposed title </span>}{row.after.title}</p>}
            {row.reason && <p className="card-description"><span className="card-label">Reason</span> {row.reason}</p>}
          </div>
          <PortalButton size="sm" onClick={() => onNavigate(resolveStudentProgressRecordRoute({
            targetModule: 'SUPERVISOR_APPOINTMENTS', recordType: 'RESEARCH_AMENDMENT', recordId: String(row.id),
          }))}>Open amendment record</PortalButton>
        </li>;
      })}
    </ul>
  </PortalCard>;
}

/** Staff view of a student's supervision and panel: the team, research changes, and each appointment's history. */
export function StudentSupervisionTab({ dossier, office, onNavigate }: {
  dossier: StudentProgressDossier;
  office: boolean;
  onNavigate: (route: string) => void;
}) {
  const team = dossier.supervisoryTeam;
  return (
    <div className="space-y-6">
      {dossier.supervisor && (
        <section aria-labelledby="record-supervisor-heading" className="space-y-4">
          <h2 id="record-supervisor-heading" className="section-label">Supervisor</h2>
          {team ? <PortalCard padding="md">
            <h3 className="section-label">Supervisory team</h3>
            <p className="card-description mt-2"><span className="card-label">Primary:</span> <span className="card-value">{team.primarySupervisor?.name ?? 'Awaiting primary appointment'}</span></p>
            <div className="mt-3 space-y-2">{team.appointments.map(appointment => <RecordDisclosure key={appointment.id} office={office} current={appointment.status === 'ACTIVE'} title={`Co-supervisor · ${appointment.supervisor.name} · ${formatProgressStatus(appointment.status)}`}><div className="card-description rounded-lg border border-slate-200 p-3">
              <span className="card-value">{appointment.supervisor.name}</span> · Co-supervisor · {formatProgressStatus(appointment.status)}
              <p className="card-description mt-1">Since {dateText(appointment.appointmentDate)}{appointment.endedAt ? ` · Ended ${dateText(appointment.endedAt)}${appointment.endReason ? ` · ${appointment.endReason}` : ''}` : ''}</p>
            </div></RecordDisclosure>)}</div>
            {team.nominations.length ? <p className="card-description mt-3">{team.nominations.filter(nomination => ['SUBMITTED_TO_CO_SUPERVISOR', 'PENDING_COORDINATOR'].includes(nomination.status)).length} pending supporting nominations</p> : null}
            <PortalButton size="sm" className="mt-3" onClick={() => onNavigate(routeForSupervisorSupervisee(dossier.student.studentId))}>View team and history</PortalButton>
          </PortalCard> : null}
          <ResearchChanges amendments={dossier.researchAmendments ?? []} onNavigate={onNavigate} />
          {dossier.supervisor.records.length === 0 ? (
            <EmptyState title="No supervisor applications" />
          ) : (
            <StaffAppointmentLifecycle
              records={dossier.supervisor.records}
              appointmentLabel="Active supervisor appointment"
              pendingLabel="Pending supervisor requests"
              renderRecord={record => <SupervisorRecord key={record.recordId} record={record} office={office} onNavigate={onNavigate} />}
            />
          )}
        </section>
      )}
      {dossier.panel && (
        <section aria-labelledby="record-panel-heading" className="space-y-4">
          <h2 id="record-panel-heading" className="section-label">Panel</h2>
          {dossier.panel.records.length === 0 ? (
            <EmptyState title="No panel records" />
          ) : (
            <StaffAppointmentLifecycle
              records={dossier.panel.records}
              appointmentLabel="Active Panel appointment"
              pendingLabel="Pending Panel nominations"
              renderRecord={record => <PanelRecord key={record.recordId ?? `${record.status}-${record.submittedAt}`} record={record} office={office} onNavigate={onNavigate} />}
            />
          )}
        </section>
      )}
    </div>
  );
}
