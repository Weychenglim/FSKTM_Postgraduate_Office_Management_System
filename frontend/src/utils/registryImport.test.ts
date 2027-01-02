import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { ImportColumn, ImportField, ImportMapping, ImportPreviewRow, RegistryImportBatch } from '../types';
import {
  IMPORT_REPORT_COLUMNS,
  batchSummary,
  columnLabel,
  derivedNotes,
  differenceWarning,
  filterImportRows,
  importOutcome,
  mappingProblems,
  problemsFirst,
  problemText,
  unusedColumns,
  registryMatchText,
  repeatedText,
  rowExplanation,
  rowProblem,
  rowsForReview,
  SKIP_PROGRAMME,
  skipNotice,
  summariseImportRows,
  unchosenProgrammes,
  withSuggestedProgrammes,
} from './registryImport';
import { buildCsv } from './csvExport';

const row = (overrides: Partial<ImportPreviewRow>): ImportPreviewRow => ({
  line: 2,
  id: 'WGA260001',
  name: 'Aisyah Rahman',
  programme: 'MASTER OF DATA SCIENCE (COURSEWORK)',
  email: 'aisyah@example.test',
  phone: '',
  status: 'Ready',
  issue: '',
  ...overrides,
});

const registered = row({
  line: 3,
  status: 'Already Registered',
  issue: 'this matric number is already registered',
  matchedBy: 'studentId',
  existing: {
    id: 'WGA250001',
    name: 'Existing Student',
    email: 'existing@example.test',
    programme: 'MASTER OF DATA SCIENCE (COURSEWORK)',
    academicStatus: 'Active',
    role: 'Student',
  },
  differences: ['name'],
});
const repeated = row({ line: 4, status: 'Duplicate In File', issue: 'same student_id as line 2', duplicateOf: 2 });
const badProgramme = row({ line: 5, status: 'Bad Programme', issue: '"X" is not an approved programme' });
const rows = [row({}), registered, repeated, badProgramme];

// counts and groups
assert.deepEqual(summariseImportRows(rows), {
  total: 4,
  ready: 1,
  alreadyRegistered: 1,
  repeated: 1,
  programmeSkipped: 0,
  skipped: 2,
  fix: 1,
});
assert.deepEqual(filterImportRows(rows, 'skipped').map((r) => r.line), [3, 4]);
assert.deepEqual(filterImportRows(rows, 'fix').map((r) => r.line), [5]);
assert.equal(filterImportRows(rows, 'all').length, 4);

// the office is told who is skipped, and why
assert.equal(skipNotice(summariseImportRows(rows)), '1 already-registered student and 1 repeated row will be skipped.');
assert.equal(
  skipNotice(summariseImportRows([registered, registered, row({})])),
  '2 already-registered students will be skipped.',
);
assert.equal(skipNotice(summariseImportRows([row({})])), '');
assert.equal(registryMatchText(registered), 'In the registry as Existing Student (WGA250001), Data Science.');
assert.equal(differenceWarning(registered), 'Name differs from the registry record. Check this Student ID.');
assert.equal(
  differenceWarning({ differences: ['name', 'id'], matchedBy: 'email' }),
  'Name and Student ID differ from the registry record. Check this email.',
);
assert.equal(differenceWarning(row({})), '');
assert.equal(
  registryMatchText({
    existing: { ...registered.existing!, id: '', programme: '', role: 'Office Staff/Admin', name: 'Puan Office' },
  }),
  'This email belongs to Puan Office, an Office Staff/Admin account.',
);
assert.equal(
  registryMatchText({ existing: { ...registered.existing!, role: 'Lecturer', name: 'Dr Lee' } }),
  'This email belongs to Dr Lee, a Lecturer account.',
);
assert.equal(repeatedText(repeated), 'Same Student ID as line 2, which is imported instead.');
assert.equal(
  repeatedText({ duplicateOf: 2, issue: 'same email as line 2' }),
  'Same email as line 2, which is imported instead.',
);
assert.equal(rowExplanation(badProgramme), 'Programme is not recognised. Choose one from the list.');
assert.equal(rowExplanation(row({})), '');

// rows to fix come first and keep their order
assert.deepEqual(problemsFirst([...rows, row({ line: 6, status: 'Missing Field' })]).map((r) => r.line), [5, 6, 2, 3, 4]);

// every reason the server gives becomes a field and a plain message
const problemFor = (issue: string, nric?: string) => {
  const problem = rowProblem({ issue, nric });
  assert.ok(problem, issue);
  return [problem.field, problemText(problem)];
};
for (const [issue, field, text] of [
  ['student_id is required', 'id', 'Student ID is missing.'],
  ['full_name is required', 'name', 'Name is missing.'],
  ['programme is required', 'programme', 'Programme is missing.'],
  ['email is required; the student needs it to activate the account', 'email', 'Email is missing.'],
  ['student_id is longer than 20 characters', 'id', 'Student ID is too long. Use 20 characters or fewer.'],
  ['full_name is longer than 150 characters', 'name', 'Name is too long. Use 150 characters or fewer.'],
  ['phone is longer than 30 characters', 'phone', 'Phone is too long. Use 30 characters or fewer.'],
  ['email is longer than 254 characters', 'email', 'Email is too long. Use 254 characters or fewer.'],
  ['address is longer than 500 characters', 'address', 'Address is too long. Use 500 characters or fewer.'],
  ["intake can't be read. Write it like 2026/2027 Semester I", 'intake', 'Intake is not valid. Write it like 2026/2027 Semester I.'],
  ['intake must be Semester I, like 2026/2027 Semester I', 'intake', 'Intake must be Semester I. Write it like 2026/2027 Semester I.'],
  ["current_semester can't be read. Write it like 2026/2027 Semester I", 'semester', 'Current semester is not valid. Write it like 2026/2027 Semester I.'],
  ['"abc" is not a valid email address', 'email', 'Email is not valid. Write it like name@siswa.um.edu.my.'],
  ['"PhD" is not an approved programme', 'programme', 'Programme is not recognised. Choose one from the list.'],
  ['NRIC and passport number are both filled in. Keep only one', 'nric', 'NRIC and passport number are both filled in. Keep only one.'],
  ['passport_number must be 5 to 20 letters and digits', 'passportNumber', 'Passport number is not valid. Use 5 to 20 letters and digits.'],
  ['Enter a phone number using digits, spaces, +, - or brackets only.', 'phone', 'Phone number is not valid. Use digits, spaces, +, - or brackets only.'],
  ["Use letters, digits, '.', '_' or '-' only in the matric number (no spaces or '/').", 'id', "Student ID is not valid. Use letters, digits, '.', '_' or '-' only."],
  ['A matric number must contain at least one digit.', 'id', 'Student ID is not valid. It must have at least one digit.'],
  ['this student_id is already used as a staff number', 'id', 'Student ID is already used as a staff number.'],
  ['this matric number or email was registered during the import', null, 'Student ID or email is already registered.'],
  ['the record could not be saved', null, 'The account could not be created. Try again.'],
  ['something new.', null, 'Something new.'],
] as const) {
  assert.deepEqual(problemFor(issue), [field, text]);
}
const NRIC_ISSUE = 'nric must have 12 digits. Excel can drop a 0 at the start';
assert.deepEqual(problemFor(NRIC_ISSUE, '99010114567'), [
  'nric',
  'NRIC must have 12 digits. This one has 11. A 0 at the start may be missing.',
]);
assert.deepEqual(problemFor(NRIC_ISSUE, '990101-14-56789'), ['nric', 'NRIC must have 12 digits. This one has 13.']);
assert.equal(rowProblem(row({})), null);
assert.equal(
  rowExplanation({ ...row({}), result: 'failed', issue: 'the record could not be saved' }),
  'The account could not be created. Try again.',
  'a checked row that failed while saving still says why',
);

// the report lists every row with its outcome
assert.equal(importOutcome({ ...row({}), result: 'created' }), 'Created');
assert.equal(importOutcome({ ...row({}), result: 'created', invitationSent: false }), 'Created, activation email not sent');
assert.equal(importOutcome({ ...registered, result: 'skipped' }), 'Skipped: already registered');
assert.equal(importOutcome({ ...repeated, result: 'skipped' }), 'Skipped: repeated in this file');
assert.equal(importOutcome({ ...badProgramme, result: 'failed' }), 'Not imported');
assert.equal(
  importOutcome({ ...row({}), result: 'created', invitationSent: false, invitationHeld: true }),
  'Created, activation email not sent yet',
);
const report = buildCsv([{ ...registered, result: 'skipped' as const }], IMPORT_REPORT_COLUMNS).split('\r\n');
assert.equal(report[0], 'Line,Student ID,Full name,Email,Programme,Outcome,Details');
assert.ok(report[1].includes('Skipped: already registered'));
assert.ok(report[1].includes('In the registry as Existing Student (WGA250001), Data Science.'));
assert.ok(report[1].includes('Name differs from the registry'));

// past batches, including ones recorded before names were kept
const batch: RegistryImportBatch = {
  id: 1,
  fileName: 'intake.xlsx',
  uploadedBy: 'Office',
  totalRows: 9,
  created: 3,
  skipped: 5,
  failed: 1,
  alreadyRegistered: 4,
  duplicateInFile: 1,
  invitationsFailed: 0,
  problems: [{ line: 3, id: 'WGA250001', result: 'skipped', issue: 'x', name: 'A', existingName: 'B' }],
  createdAt: '2026-10-12T10:00:00+08:00',
};
assert.equal(batchSummary(batch), '3 created · 4 already registered · 1 repeated · 1 not imported');
assert.equal(
  batchSummary({ ...batch, alreadyRegistered: undefined, duplicateInFile: undefined, skipped: 2, failed: 0 }),
  '3 created · 2 already registered',
);
assert.equal(
  batchSummary({ ...batch, invitationsFailed: 2 }),
  '3 created · 4 already registered · 1 repeated · 1 not imported · 2 emails not sent',
);
assert.equal(batchSummary({ ...batch, alreadyRegistered: 0, duplicateInFile: 0, failed: 0, invitationsFailed: 1 }), '3 created · 1 email not sent');
// matching the file's own columns
const fields: ImportField[] = [
  { key: 'student_id', label: 'Student ID', required: true },
  { key: 'full_name', label: 'Full name', required: true },
  { key: 'programme', label: 'Programme', required: true },
  { key: 'email', label: 'Email', required: true },
  { key: 'phone', label: 'Phone', required: false },
  { key: 'intake', label: 'Intake', required: false },
  { key: 'current_semester', label: 'Current semester', required: false },
  { key: 'nric', label: 'NRIC', required: false },
  { key: 'passport_number', label: 'Passport number', required: false },
  { key: 'address', label: 'Address', required: false },
];
const mapping: ImportMapping = {
  student_id: 1,
  full_name: 2,
  programme: 4,
  email: 5,
  phone: null,
  intake: null,
  current_semester: null,
  nric: null,
  passport_number: null,
  address: null,
};
assert.deepEqual(mappingProblems(mapping, fields), []);
assert.deepEqual(mappingProblems({ ...mapping, email: null, programme: null }, fields), [
  'Choose a column for: Programme, Email.',
]);
assert.deepEqual(mappingProblems({ ...mapping, programme: null }, fields, ['programme']), []);
assert.deepEqual(mappingProblems({ ...mapping, programme: null, email: null }, fields, ['programme']), [
  'Choose a column for: Email.',
]);
assert.deepEqual(mappingProblems({ ...mapping, phone: 2 }, fields), [
  'One column is chosen for both Full name and Phone.',
]);
const columns: ImportColumn[] = [
  { index: 0, letter: 'A', header: 'Bil', samples: ['1', '2'], suggestedField: null },
  { index: 1, letter: 'B', header: 'No. Matrik', samples: ['WQD1'], suggestedField: 'student_id' },
  { index: 2, letter: 'C', header: 'Nama', samples: ['Siti'], suggestedField: 'full_name' },
  { index: 3, letter: 'D', header: '', samples: ['990101-14-5678'], suggestedField: null },
  { index: 4, letter: 'E', header: 'Program', samples: [], suggestedField: 'programme' },
  { index: 5, letter: 'F', header: 'E-mel', samples: ['a@b.test'], suggestedField: 'email' },
  { index: 6, letter: 'G', header: '', samples: [], suggestedField: null },
];
assert.deepEqual(unusedColumns(columns, mapping), ['Bil', 'Column D']);
assert.equal(columnLabel(columns[3]), 'Column D');
assert.equal(columnLabel(columns[1]), 'No. Matrik');

// programme names in the file: one choice per name, or skip its rows
const programmeValues = [
  { key: 'masterofdatascience', value: 'Master of Data Science', rows: 2, suggestion: 'MASTER OF DATA SCIENCE (COURSEWORK)', source: 'similar' as const },
  { key: 'mds', value: 'MDS', rows: 1, suggestion: null, source: null },
  { key: 'phd', value: 'PhD', rows: 3, suggestion: SKIP_PROGRAMME, source: 'saved' as const },
];
assert.deepEqual(withSuggestedProgrammes(programmeValues, {}), {
  masterofdatascience: 'MASTER OF DATA SCIENCE (COURSEWORK)',
  phd: SKIP_PROGRAMME,
});
assert.deepEqual(
  withSuggestedProgrammes(programmeValues, { masterofdatascience: 'MASTER OF CYBER SECURITY (COURSEWORK)' }),
  { masterofdatascience: 'MASTER OF CYBER SECURITY (COURSEWORK)', phd: SKIP_PROGRAMME },
  "the office's own choice is never replaced by a suggestion",
);
assert.deepEqual(unchosenProgrammes(programmeValues, withSuggestedProgrammes(programmeValues, {})), ['MDS']);
const mapped = row({ line: 6, programme: 'MASTER OF DATA SCIENCE (COURSEWORK)', programmeInFile: 'MDS' });
assert.deepEqual(rowsForReview([mapped, row({})]).map((r) => r.programme), ['MDS', 'MASTER OF DATA SCIENCE (COURSEWORK)']);
const skippedProgramme = row({ line: 7, programme: 'PhD', status: 'Programme Skipped', issue: 'you chose to skip the programme "PhD"' });
const withSkipped = summariseImportRows([...rows, skippedProgramme]);
assert.equal(withSkipped.programmeSkipped, 1);
assert.equal(withSkipped.skipped, 3);
assert.equal(withSkipped.fix, 1, 'a skipped programme is not a row to fix');
assert.equal(
  skipNotice(withSkipped),
  '1 already-registered student, 1 repeated row and 1 row from a skipped programme will be skipped.',
);
assert.deepEqual(filterImportRows([...rows, skippedProgramme], 'skipped').map((r) => r.line), [3, 4, 7]);
assert.equal(rowExplanation(skippedProgramme), 'you chose to skip the programme "PhD"');
assert.equal(
  importOutcome({ ...skippedProgramme, result: 'skipped' }),
  'Skipped: you chose to skip this programme',
);
assert.equal(
  batchSummary({ ...batch, programmeSkipped: 6 }),
  '3 created · 4 already registered · 1 repeated · 6 skipped by programme · 1 not imported',
);

// emails filled from the Student ID, and the Student ID rule
const filledRow = row({
  line: 8,
  id: '23004955',
  idInFile: '23004955/1',
  email: '23004955@siswa.um.edu.my',
  emailFilled: true,
});
assert.deepEqual(derivedNotes(filledRow), [
  'Student ID in the file: 23004955/1.',
  'Email filled from the Student ID: 23004955@siswa.um.edu.my.',
]);
assert.deepEqual(derivedNotes(row({})), []);
const [reviewedFilled] = rowsForReview([filledRow]);
assert.deepEqual(
  [reviewedFilled.id, reviewedFilled.email],
  ['23004955/1', ''],
  'a reviewed file sends back what the file had, so the choices apply again',
);
assert.equal(rowsForReview([row({})])[0].email, 'aisyah@example.test');
assert.deepEqual(mappingProblems({ ...mapping, email: null }, fields, ['email']), []);
assert.ok(
  buildCsv([{ ...filledRow, result: 'created' as const }], IMPORT_REPORT_COLUMNS).includes(
    'Email filled from the Student ID: 23004955@siswa.um.edu.my.',
  ),
);
assert.equal(
  batchSummary({ ...batch, failed: 0, alreadyRegistered: 0, duplicateInFile: 0, emailsFilled: 2 }),
  '3 created · 2 emails filled from Student ID',
);

// the screen uses all of this
const registry = readFileSync(resolve('src/components/StudentRegistry.tsx'), 'utf8');
assert.match(registry, /inspectStudentImport\(file, first\)/, 'a new file is described before its rows are checked');
assert.match(registry, /if \(layout\.layoutRecognised\)/, 'our own template skips the Match step');
assert.match(registry, /<RegistryImportMatch\b/, 'other layouts stop at Match columns');
assert.match(registry, /previewWithChoices\(reviewedFile\(edited\), reviewedOptions\(\)\)/, 'edited rows are sent back in our own layout');
assert.match(
  registry,
  /commitStudentImport\(file, \{\s*\.\.\.\(editedSet \? reviewedOptions\(\) : importOptions\(\)\),\s*rememberLayout: layoutToRemember\(\),\s*\}\)/,
  'the confirmed matches go with every import, edited or not',
);
assert.match(registry, /useProfile: keepSavedMatches/, 'saved matches stay set aside once the office says so');
const matchStep = readFileSync(resolve('src/components/RegistryImportMatch.tsx'), 'utf8');
assert.match(matchStep, /Matched the same way as your import on \{formatMalaysiaDate\(layout\.profileAppliedAt\)\}/);
assert.match(registry, /Change column matches/);
assert.match(registry, /<RegistryImportResult\b/, 'the import result must be shown, not only a toast');
assert.match(registry, /onClick=\{\(\) => \{\s*setCommitError\(null\);\s*setConfirmingImport\(true\);/, 'creating accounts is confirmed first');
assert.match(registry, /if \(saved && importRowGroup\(saved\) === 'fix'\) return saved;/, 'a row that is still wrong stays in the form');
assert.match(registry, /previewWithChoices\(reviewedFile\(notImported\), reviewedOptions\(\)\)/, 'rows left over from an import are checked again');
assert.match(registry, /showImportRows\('skipped'\)/, 'the skip notice must open the skipped rows');
assert.match(registry, /bulk: 'Bulk Import \(Excel or CSV\)'/);
assert.doesNotMatch(registry, /sendInvites|Send later|sendCredentialsImmediately/, 'activation emails always go out straight away');
assert.doesNotMatch(registry, /Recent Imports|Registry Snapshot/, 'the import page has neither card');
assert.match(registry, /<RegistryImportProgrammes\b/, 'programme names are chosen on the Check rows step');
assert.match(registry, /const response = await previewWithChoices\(file, options\)/, 'suggested choices are shown with their effect');
assert.match(registry, /rowsToCsv\(rowsForReview\(rows\)\)/, 'a reviewed file keeps the names the office mapped');
assert.match(registry, /programmeMap: programmeChoices/);
assert.match(registry, /fillEmail,\s*idRule: dropIdSuffix \? STUDENT_ID_RULE : null,/, 'both options go with every check and import');
assert.match(registry, /emailFilled: email === rec\.email \? rec\.emailFilled : undefined/, 'a typed email is no longer marked as filled');
assert.doesNotMatch(registry, /Bulk Import via CSV/);
assert.doesNotMatch(registry, /Paste Rows|pastedRowsFile/, 'the upload card takes files only');
assert.match(registry, /hasHeader: importHasHeader/, 'rows without column names stay that way');
assert.match(matchStep, /label: 'No column names'/);
assert.match(registry, /Download Excel Template/, 'the Excel template is the main template');
assert.doesNotMatch(registry, /The template has the exact layout/);

console.log('Registry import listing tests passed.');
