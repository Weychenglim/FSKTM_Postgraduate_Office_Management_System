import { request } from './apiClient';
import type { CapacityReassessmentWorkspace } from '../types/capacityReassessment';

const base = '/appointments/capacity-reassessments';

export const getCapacityReassessments = (studentId?: number) =>
  request<CapacityReassessmentWorkspace>(`${base}/${studentId === undefined ? '' : `?studentId=${studentId}`}`);
