import type {
  StudentProgressDossier,
  StudentProgressSection,
  StudentProgressTab,
  StudentProgressTarget,
  StudentProgressVisibility,
} from '../types';
import {
  APP_ROUTES,
  routeForMarkRecord,
  routeForPanelRecommendation,
  routeForPanelRecord,
  routeForSupervisorApplication,
  routeForSupervisorResearchRequest,
} from '../constants/routes';
import { lecturerMarksTaskRoute } from './lecturerMarksRoutes';

export const formatProgressStatus = (
  status: string | null | undefined,
): string => {
  if (!status) return '-';
  return status
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export const visibleProgressTabs = (
  sections: StudentProgressDossier['visibleSections'],
  visibility: StudentProgressVisibility = 'INTERNAL',
): StudentProgressTab[] => visibility === 'INTERNAL'
  ? sections
  : sections.filter((section) => section !== 'MARKS');

export const hasProgressSection = (
  sections: StudentProgressSection[],
  section: StudentProgressSection,
): boolean => sections.includes(section);

export const resolveStudentProgressRecordRoute = (
  target: StudentProgressTarget & { taskId?: string; appointment?: { appointmentId?: number } | null },
  office = false,
): string => {
  if (
    target.targetModule === 'SUPERVISOR_APPOINTMENTS'
    && target.recordType === 'SUPERVISOR_APPLICATION'
    && target.recordId
  ) {
    return routeForSupervisorApplication(office ? 'request-' + target.recordId : target.recordId);
  }
  if (target.targetModule === 'PANEL_APPOINTMENTS' && target.recordType === 'PANEL_RECOMMENDATION') {
    if (office && target.appointment?.appointmentId) {
      return routeForPanelRecord('appointment-' + target.appointment.appointmentId);
    }
    if (target.recordId) {
      return office
        ? routeForPanelRecord('recommendation-' + target.recordId)
        : routeForPanelRecommendation(target.recordId);
    }
  }
  if (target.targetModule === 'SUPERVISOR_APPOINTMENTS') {
    if (target.recordType === 'RESEARCH_AMENDMENT' && target.recordId) return routeForSupervisorResearchRequest(target.recordId);
    return APP_ROUTES.supervisorAppointments;
  }
  if (target.targetModule === 'PANEL_APPOINTMENTS') {
    return APP_ROUTES.panelAppointments;
  }
  if (target.targetModule === 'MARKS') {
    const taskId = target.taskId ?? target.recordId;
    if (target.recordType === 'MARK_TASK' && taskId && /^[1-9]\d*$/.test(taskId)) {
      if (office) return routeForMarkRecord('MRK-' + taskId.padStart(5, '0'));
      const id = Number(taskId);
      if (Number.isSafeInteger(id)) return lecturerMarksTaskRoute(id);
    }
    return APP_ROUTES.marks;
  }
  return APP_ROUTES.dashboard;
};
