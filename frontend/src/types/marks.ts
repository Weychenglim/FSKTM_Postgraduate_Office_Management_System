/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Marks Entry & Management domain models (UC24-UC29).

export type MarkStatus = 'Superseded' | 'Submitted' | 'Draft' | 'Not Started' | 'Overdue' | 'Closed' | 'Review Required';
export type MarkAssessment = '' | 'P1' | 'P2';

export type DeadlineState =
  | 'NO_DEADLINE'
  | 'UPCOMING'
  | 'DUE_TODAY'
  | 'OVERDUE'
  | 'COMPLETE';

export interface DeadlineMetadata {
  effectiveDueAt?: string | null;
  periodEffectiveStatus?: EvaluationPeriodEffectiveStatus;
  periodLifecycleStatus?: EvaluationPeriodLifecycle;
  canEdit?: boolean;
  canSubmit?: boolean;
  canGrantCompletionWindow?: boolean;
  completionWindow?: CompletionWindow | null;
  dueAt?: string | null;
  daysUntilDue?: number | null;
  deadlineState?: DeadlineState | null;
}

export interface MarkRecord extends DeadlineMetadata {
  periodId?: number;
  periodName?: string;
  assessment?: MarkAssessment;
  stageReviewRequired?: boolean;
  submissionConflict?: boolean;
  hasActiveCompletionWindow?: boolean;
  id: string; // Record ID e.g. "MRK-2025-021"
  studentId: string;
  studentName: string;
  studentInitials: string;
  researchTitle: string;
  panelMember: string;
  evaluatorId?: number;
  evaluatorRole?: EvaluationTaskRole;
  evaluatorRoleLabel?: string;
  semester: string;
  programme: string;
  totalMark: string | null; // "88.00" once submitted, "Draft" if draft, or null if not started
  status: MarkStatus;
  countsTowardsCompletion?: boolean;
  submittedDate: string; // "12 Dec 2025" or "-"
  rubricScores?: Record<string, number>;
  taskLifecycleStatus?: 'ACTIVE' | 'PAUSED' | 'RETIRED';
  pausedAt?: string | null;
  pauseReason?: string | null;
  retiredAt?: string | null;
  retirementReason?: string | null;
}

// Rubric components (UC26).
export interface RubricComponent {
  id: number | string;
  code?: string;
  name: string;
  description: string;
  maxMarks: number | string;
  required: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  isActive?: boolean;
  displayOrder?: number;
}

export type EvaluationPeriodLifecycle = 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'ARCHIVED';
export type EvaluationPeriodEffectiveStatus = 'DRAFT' | 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'ARCHIVED';

export interface MarksConfigurationAuditEvent {
  id: number;
  entityType: 'RUBRIC' | 'PERIOD';
  entityId: number;
  action: string;
  actorName: string;
  actorRole: string;
  reason: string;
  beforeValues: Record<string, unknown>;
  afterValues: Record<string, unknown>;
  createdAt: string;
}

export interface RubricVersion {
  allowedEvaluatorRoles?: Array<'SUPERVISOR' | 'PANEL'>;
  isArchived?: boolean;
  usage?: {id: number; name: string; semester: string; status: string}[];
  id: number;
  familyCode: string;
  code: string;
  name: string;
  description: string;
  version: number;
  targetMark: string;
  componentTotal: string;
  isReady: boolean;
  isLocked: boolean;
  isActive: boolean;
  supersedesId: number | null;
  components: RubricComponent[];
  auditEvents?: MarksConfigurationAuditEvent[];
}

// Evaluation task assignment preview rows (UC25).
export type EvaluationPreviewStatus = 'GENERATED' | 'PENDING' | 'NOTIFIED' | 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | 'OVERDUE';
export type EvaluationTaskRole = 'SUPERVISOR' | 'PANEL';

export interface EvaluationTaskTotals {
  total: number;
  supervisor: number;
  panel: number;
  submitted: number;
  incomplete: number;
  overdue: number;
}

export interface EvaluationPeriodOption {
  assessment?: '' | 'P1' | 'P2';
  id: number;
  name: string;
  semester: string;
  semesterId: number | null;
  semesterCode: string | null;
  rubricId: number;
  rubricName: string;
  programmeScope: 'ALL' | 'SELECTED';
  programmes: string[];
  evaluatorRoles: Array<'SUPERVISOR' | 'PANEL'>;
  opensAt: string | null;
  closesAt: string | null;
  isOpen: boolean;
  lifecycleStatus: EvaluationPeriodLifecycle;
  effectiveStatus: EvaluationPeriodEffectiveStatus;
  publishedAt?: string | null;
  closedAt?: string | null;
  archivedAt?: string | null;
  rubric?: RubricVersion;
  auditEvents?: MarksConfigurationAuditEvent[];
  taskTotals: EvaluationTaskTotals;
  missingTaskCount?: number;
}

export interface EvaluationRecipientPreview {
  periodId: number;
  generatedAt: string;
  recipients: Array<{
    studentId: number | null;
    matricNo: string;
    studentName: string;
    programme: string;
    evaluatorId: number;
    evaluatorName: string;
    evaluatorRole: 'SUPERVISOR' | 'PANEL';
    taskStatus: 'EXISTING' | 'NEW' | 'PAUSED' | 'BLOCKED' | 'ALREADY_SUBMITTED';
  }>;
  totals: { students: number; supervisor: number; panel: number; total: number; existing: number; new: number };
  missingAppointments: { supervisor: number; panel: number };
  eligibility?: { expectedStudents: number; excludedStudents: number; reasonCounts: Record<string, number> };
  exclusions?: Array<{ studentId: number | null; matricNo: string; studentName: string; programme: string; reason: string }>;
  missingAssignments?: Array<{ studentId: number; matricNo: string; studentName: string; programme: string; reason: string }>;
  configurationIssues?: string[];
  semesterId?: number | null;
}

export type MarkRecordPeriod = Pick<EvaluationPeriodOption,
  'id' | 'name' | 'semester' | 'assessment' | 'lifecycleStatus' | 'effectiveStatus'> & { closesAt?: string | null };

export interface MarkRecordDetail extends DeadlineMetadata {
  recordId: string;
  needsLateSubmissionDecision?: boolean;
  stageReviewRequired?: boolean;
  submissionConflict?: boolean;
  officeActions?: {
    canCorrect: boolean;
    canReopen: boolean;
    version: string | null;
  };
  taskId: number;
  student: {
    studentId: string;
    name: string;
    programme: string;
    semester: string;
    researchTitle: string;
  };
  evaluator: {
    userId: number;
    name: string;
    email: string;
    staffId: string;
    department: string;
    role: EvaluationTaskRole;
    roleLabel: string;
  };
  assignment: {
    assignedAt: string;
    assignedBy: string | null;
    lifecycleStatus: 'ACTIVE' | 'PAUSED' | 'RETIRED';
    pausedAt: string | null;
    pausedBy: string | null;
    pauseReason: string | null;
    retiredAt: string | null;
    retiredBy: string | null;
    retirementReason: string | null;
  };
  period: DeadlineMetadata & {
    id: number;
    semesterId?: number | null;
    name: string;
    assessment?: MarkAssessment;
    semester: string;
    opensAt: string | null;
    closesAt: string | null;
    lifecycleStatus: EvaluationPeriodLifecycle;
    effectiveStatus: EvaluationPeriodEffectiveStatus;
  };
  rubric: {
    id: number;
    familyCode: string;
    name: string;
    version: number;
    targetMark: string;
    componentTotal: string;
    components: Array<RubricComponent & {
      marksAwarded: string | null;
      feedback: string;
    }>;
  };
  entry: {
    status: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED' | 'SUPERSEDED';
    totalMark: string | null;
    comments: string;
    submittedAt: string | null;
    updatedAt: string | null;
    isLocked: boolean;
  };
  correctionHistory: Array<{
    id: number;
    action: 'CORRECT' | 'REOPEN';
    actorName: string;
    actorRole: string;
    reason: string;
    beforeValues: Record<string, unknown>;
    afterValues: Record<string, unknown>;
    createdAt: string;
  }>;
  handoverHistory: Array<{
    id: number;
    replacementTaskId: number | null;
    actorName: string;
    reason: string;
    draftSnapshot: Record<string, unknown>;
    createdAt: string;
  }>;
}

export interface MarksAssignmentStudentOption {
  studentId: string;
  studentName: string;
  programme: string;
  semester: string;
  researchTitle: string;
  supervisorName: string;
}

export interface MarksAssignmentLecturerOption {
  userId: number;
  staffId: string;
  fullName: string;
  department: string;
  email: string;
}

export interface EvaluationPreviewTask extends DeadlineMetadata {
  taskId?: number;
  id: string;
  periodId?: number;
  studentId: string;
  studentName: string;
  researchTitle: string;
  panelMember: string;
  evaluatorId?: number;
  evaluatorRole?: EvaluationTaskRole;
  evaluatorRoleLabel?: string;
  semester: string;
  status: EvaluationPreviewStatus;
}

export interface MarksAssignmentOptions {
  students: MarksAssignmentStudentOption[];
  lecturers: MarksAssignmentLecturerOption[];
  tasks: EvaluationPreviewTask[];
}

export interface MarksAssignmentSearchResults<T> {
  results: T[];
  total: number;
  limit: number;
}

// Lecturer marks-entry task (UC24). Owned by LecturerMarksEntry and re-used by
// MarkEntryDetail, MarksEntryHistory, and SubmittedMarkDetail.
export type EvaluationStatus = 'NOT STARTED' | 'DRAFT SAVED' | 'SUBMITTED';

export interface EvaluationTaskComponent {
  id: number;
  code: string;
  name: string;
  description: string;
  maxMarks: string;
  required: boolean;
  marksAwarded: string | null;
  feedback: string;
}

export interface EvaluationTask extends DeadlineMetadata {
  superseded?: boolean;
  assessment?: MarkAssessment;
  opensAt?: string | null;
  closesAt?: string | null;
  assignedAt?: string | null;
  writeVersion?: string;
  id?: number;
  studentId: string;
  studentName: string;
  initials: string;
  researchTitle: string;
  semester: string;
  deadline: string;
  status: EvaluationStatus;
  evaluatorRole?: EvaluationTaskRole;
  evaluatorRoleLabel?: string;
  // Interactive rubric components from the evaluation form.
  problemDefinitionScore?: number;       // max 20
  problemDefinitionFeedback?: string;
  literatureReviewScore?: number;        // max 20
  literatureReviewFeedback?: string;
  methodologyScore?: number;            // max 25
  methodologyFeedback?: string;
  technicalUnderstandingScore?: number;  // max 20
  technicalUnderstandingFeedback?: string;
  presentationScore?: number;           // max 15
  presentationFeedback?: string;
  comments?: string;
  submittedDate?: string;
  submittedAt?: string | null;
  taskLifecycleStatus?: 'ACTIVE' | 'PAUSED' | 'RETIRED';
  periodId?: number;
  periodName?: string;
  rubricName?: string;
  rubricVersion?: number;
  totalMark?: string | null;
  components?: EvaluationTaskComponent[];
}

export interface CompletionWindow {
  id: number;
  taskId: number;
  deadline: string;
  status: string;
  reason: string;
  grantedBy: { id: number; name: string };
  createdAt: string;
  revokedAt: string | null;
  revocationReason: string;
  supersedesId: number | null;
  canRevoke: boolean;
}
  export interface CompletionWindowRegisterRow extends CompletionWindow {
    studentId:string; studentName:string; programme:string;
    evaluatorName:string; evaluatorRole:string; submissionStatus?:string;
  }
export interface ClosureCounts { submitted: number; notStarted: number; draft: number; paused: number; activeWindows: number; unfinished: number }
export interface ClosurePreview {
  disputedAssignments?: number;
  expiringAppointments?: { kind: string; id: number; student: string; matricNo: string; status: string; needsSupervisor?: boolean }[];
  previewToken: string;
  semesterId: number | null;
  periods: Array<ClosureCounts & { periodId: number; name: string }>;
  totals: ClosureCounts;
  requiresAcknowledgement: boolean;
}
export interface ClosureApproval { previewToken: string; acknowledgeUnfinished: boolean }
