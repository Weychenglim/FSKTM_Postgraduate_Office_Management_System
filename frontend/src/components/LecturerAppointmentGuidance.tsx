import React from 'react';
import { AppointmentGuidance } from './AppointmentPrimitives';

export function LecturerAppointmentGuidance() {
  return <AppointmentGuidance cards={[
    { title: 'Reviewing research changes', content: <p>Only the primary supervisor can approve or reject title and abstract changes. Approval updates the research profile immediately.</p> },
  ]} />;
}
