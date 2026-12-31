import {APP_ROUTES,routeForMarkRecord,routeForPanelRecord,routeForSupportingSupervisorRequest,routeForSupervisorApplication,routeForSupervisorResearchRequest} from '../constants/routes';
import type {OfficeAttentionRecord,OfficeAttentionSummary} from '../services/officeAttentionApi';

export const officeAttentionPreview=(summary:OfficeAttentionSummary[])=>summary.slice(0,4);
const MODULE_PAGES:Partial<Record<OfficeAttentionSummary['category'],string>>={letters:APP_ROUTES.lettersRequests,questions:APP_ROUTES.faqQuestions};
function requestRoute(type:OfficeAttentionRecord['recordType'],id:OfficeAttentionRecord['recordId']) {
  if(!id)return;
  if(type==='SUPERVISOR_APPLICATION')return routeForSupervisorApplication(`request-${id}`);
  if(type==='CO_SUPERVISOR_NOMINATION')return routeForSupportingSupervisorRequest(id);
  if(type==='RESEARCH_AMENDMENT')return routeForSupervisorResearchRequest(id);
  if(type==='PANEL_RECOMMENDATION')return routeForPanelRecord(`recommendation-${id}`);
}
export function officeAttentionCategoryRoute(group:OfficeAttentionSummary):string {
  const {category,responsibility,singleRequest}=group;
  if(category==='documents')return APP_ROUTES.supervisorAppointmentRequirements;
  if(group.count===1 && singleRequest && (category==='supervision'||category==='panel')){
    const route=requestRoute(singleRequest.recordType,singleRequest.recordId);
    if(route)return route;
  }
  return MODULE_PAGES[category]??`${APP_ROUTES.dashboardAttention}?${new URLSearchParams({category,responsibility})}`;
}
export function officeAttentionRecordRoute(row:OfficeAttentionRecord):string {
  const id=row.recordId;
  if(MODULE_PAGES[row.category])return MODULE_PAGES[row.category] as string;
  if(row.recordType==='SUPERVISOR_DOCUMENT_REQUIREMENTS')return APP_ROUTES.supervisorAppointmentRequirements;
  if(row.recordType==='RECONCILIATION_ISSUE')return id
    ? `${APP_ROUTES.dashboardWorkflowReconciliation}?${new URLSearchParams({issue:id})}`
    : APP_ROUTES.dashboardWorkflowReconciliation;
  if(row.recordType==='LECTURER_CAPACITY')return `${APP_ROUTES.dashboardLecturerCapacity}?${new URLSearchParams(id?{lecturer:id}:{})}`;
  if(row.recordType==='EVALUATION_TASK')return id&&/^\d+$/.test(id)?routeForMarkRecord(`MRK-${id.padStart(5,'0')}`):APP_ROUTES.marksRecords;
  if(row.id==='task_upload')return APP_ROUTES.dashboardTimeline;
  return requestRoute(row.recordType,id)??(row.category==='panel'?APP_ROUTES.panelAppointments:APP_ROUTES.supervisorAppointments);
}
