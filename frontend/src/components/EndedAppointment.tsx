import React, { useEffect, useState } from 'react';
import { getEndedAppointment, type EndedAppointmentRecord } from '../services/appointmentsApi';
import { formatMalaysiaDate, formatMalaysiaDateTime } from '../utils/malaysiaDateTime';
import { PanelDetailFact } from './PanelDetailLayout';
import { PortalCard } from './PortalPrimitives';
import { RecordPage } from './RecordPage';
import { ErrorState, LoadingState } from './StateViews';

interface Props {
  kind: 'supervisor' | 'panel';
  appointmentId: string;
  onBack: () => void;
}

export function EndedAppointment({ kind, appointmentId, onBack }: Props) {
  const [record, setRecord] = useState<EndedAppointmentRecord | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const role = kind === 'supervisor' ? 'Supervisor' : 'Panel';

  useEffect(() => {
    let current = true;
    setError('');
    setRecord(null);
    getEndedAppointment(kind, appointmentId).then(data => {
      if (current) setRecord(data);
    }).catch(() => {
      if (current) setError('This appointment is unavailable. Check that you are signed in with the account that received the notice.');
    });
    return () => { current = false; };
  }, [kind, appointmentId, attempt]);

  return <RecordPage title={`${role} appointment ended`} backLabel={`Back to ${role} Appointments`} onBack={onBack}>
    {error ? <ErrorState message={error} onRetry={() => setAttempt(n => n + 1)} />
      : !record ? <LoadingState message="Loading appointment…" />
      : <PortalCard padding="lg">
          <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            <PanelDetailFact title="Student" value={record.studentName} />
            <PanelDetailFact title={kind === 'supervisor' ? 'Primary supervisor' : 'Panel member'} value={record.lecturerName} />
            <PanelDetailFact title="Appointed on" value={formatMalaysiaDate(record.appointmentDate)} />
            <PanelDetailFact title="Ended on" value={record.endedAt ? formatMalaysiaDateTime(record.endedAt) : null} />
          </dl>
        </PortalCard>}
  </RecordPage>;
}
