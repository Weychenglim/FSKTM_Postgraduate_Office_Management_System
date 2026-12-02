import React from 'react';
import { UsersRound, ClipboardCheck, Clock3 } from 'lucide-react';
import type {PanelWorkloadSummary} from '../types';
import {AppointmentSummaryCard,AppointmentWorkloadDetails} from './AppointmentPrimitives';
import {capacityStateLabel} from '../utils/lecturerCapacity';
import {formatMalaysiaDate} from '../utils/malaysiaDateTime';

export function PanelLecturerWorkloadCard({workload}:{workload:PanelWorkloadSummary}) {
  const count=workload.workloadCount??workload.currentStudents;
  const limit=workload.capacityState==='NOT_CONFIGURED'?0:workload.workloadLimit;
  return <AppointmentSummaryCard icon={UsersRound} title="Panel workload" stackedHeading
    value={limit>0?`${count} of ${limit}`:count} unit={limit>0?(limit===1?'place used':'places used'):undefined}
    badge={workload.capacityState==='AVAILABLE'&&workload.availableSlots===1?'1 place remaining':workload.capacityState?capacityStateLabel(workload.capacityState):'Not configured'}
    tone={workload.selectable&&workload.availableSlots!==1?'success':'warning'}
    supportingContent={<AppointmentWorkloadDetails active={workload.confirmedAppointments} reserved={workload.pendingNominations}
      available={workload.capacityState==='NOT_CONFIGURED'?undefined:workload.availableSlots}
      unavailable={workload.capacityState==='TEMPORARILY_UNAVAILABLE'&&workload.unavailableUntil?`Unavailable through ${formatMalaysiaDate(workload.unavailableUntil)}.`:undefined}
      className="text-xs font-medium leading-snug tabular-nums text-slate-600" />}/>;
}

export function PanelLecturerSummaryCards({workload,reviewCount,awaitingCoordinatorCount}:{workload:PanelWorkloadSummary;reviewCount:number;awaitingCoordinatorCount:number}) {
  return <div className="grid gap-4 md:grid-cols-3">
    <PanelLecturerWorkloadCard workload={workload}/>
    <AppointmentSummaryCard icon={ClipboardCheck} title="Needs your review" stackedHeading value={reviewCount} unit={reviewCount===1?'request':'requests'}/>
    <AppointmentSummaryCard icon={Clock3} title="Awaiting Coordinator" stackedHeading value={awaitingCoordinatorCount} unit={awaitingCoordinatorCount===1?'request':'requests'}/>
  </div>;
}
