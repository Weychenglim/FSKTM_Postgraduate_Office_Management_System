import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const routes = fs.readFileSync(new URL('../constants/routes.ts', import.meta.url), 'utf8');
const record = fs.readFileSync(new URL('./StudentRecordPage.tsx', import.meta.url), 'utf8');
const movedTabs = ['./StudentSupervisionTab.tsx', './StudentMarksTab.tsx', './StudentMilestones.tsx', './StudentProgressParts.tsx']
  .map((file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
const studentDashboard = fs.readFileSync(new URL('./StudentDashboard.tsx', import.meta.url), 'utf8');
const reports = fs.readFileSync(new URL('./WorkflowReports.tsx', import.meta.url), 'utf8');
const supervisor = fs.readFileSync(
  new URL('./SupervisorAppointmentManagement.tsx', import.meta.url),
  'utf8',
);
const panel = fs.readFileSync(
  new URL('./PanelAppointmentManagement.tsx', import.meta.url),
  'utf8',
);
const marks = fs.readFileSync(new URL('./MarkEntryRecords.tsx', import.meta.url), 'utf8');
const coordinatorSupervisor = fs.readFileSync(
  new URL('./CoordinatorSupervisorApprovals.tsx', import.meta.url),
  'utf8',
);
const lecturerSupervisor = fs.readFileSync(
  new URL('./LecturerSupervisorAppointments.tsx', import.meta.url),
  'utf8',
);
const lecturerPanel = fs.readFileSync(
  new URL('./LecturerPanelAppointments.tsx', import.meta.url),
  'utf8',
);
const lecturerMarks = fs.readFileSync(
  new URL('./LecturerMarksEntry.tsx', import.meta.url),
  'utf8',
);

// The Dossier page is merged into the Registry Student Record; its old links redirect.
assert.equal(fs.existsSync(new URL('./StudentProgressDossier.tsx', import.meta.url)), false);
assert.match(routes, /dashboardProgress:\s*'\/dashboard\/progress'/);
assert.doesNotMatch(routes, /routeForStudentProgress/);
assert.doesNotMatch(app, /StudentProgressDossier/);
assert.match(app, /isDashboardProgressRoute \? \(\s*<Navigate to=\{progressRedirect\} replace \/>/);
assert.match(app, /if \(isStudentWorkspace\) return APP_ROUTES\.myProfile;/);
assert.equal((app.match(/onNavigateToDossier=\{openStudentRecord\}/g) ?? []).length, 7, 'Every View student record button opens the Student Record');
assert.match(app, /onOpenDossier=\{openStudentRecord\}/);
assert.match(app, /recordReturn=\{hasStudentRecordSource \?/, 'The Student Record returns to where it was opened from');
assert.match(studentDashboard, /View my profile/);
assert.doesNotMatch(studentDashboard, /View My Academic Record/);
assert.match(reports, /routeForStudentRecord/);
assert.match(reports, /View student record/);
assert.match(supervisor, /View student record/);
assert.match(panel, /onOpenStudent=\{onNavigateToDossier\}/);
assert.doesNotMatch(fs.readFileSync(new URL('./PanelBrowse.tsx', import.meta.url),'utf8'), /View student record/, 'Panel tables keep one record action; student navigation lives inside details');
assert.match(marks, /onViewRecordDetail\(rec.id\).*View marks/, 'The Marks table opens the mark record through its row action');
assert.match(coordinatorSupervisor, /View student record/);
assert.match(lecturerSupervisor, /View student record/);
assert.match(lecturerPanel, /onOpenStudent=\{onNavigateToDossier\}/);
assert.doesNotMatch(lecturerMarks, /View student record/, 'Lecturer marking lists keep only the marking action');

assert.match(record, /supervision: 'Supervisor & Panel'/);
assert.match(record, /marks: 'Marks'/);
assert.match(record, /documents: 'Documents'/);
assert.match(record, /getStudentProgressDossier\(student\.id\)/, 'Supervisor, panel and marks come from the progress dossier API');
assert.match(
  movedTabs[0],
  /onNavigate\(routeForSupervisorSupervisee\(dossier\.student\.studentId\)\)\}>View team and history/,
  'The team action opens the current student’s supervision detail',
);
for (const source of movedTabs) {
  assert.doesNotMatch(source, />\s*(Approve|Reject|Cancel|Submit)\s*</, 'Moved progress tabs stay read-only');
}

console.log('Student Record integration tests passed');
