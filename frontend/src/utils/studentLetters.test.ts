import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SIDEBAR_ITEMS, STUDENT_SIDEBAR_LABELS } from '../constants/navigation';

const source = (file: string) => readFileSync(resolve('src', file), 'utf8');

// students see File Submission and Letters; staff keep the module names
assert.equal(STUDENT_SIDEBAR_LABELS[SIDEBAR_ITEMS.FILE_MANAGEMENT], 'File Submission');
assert.equal(STUDENT_SIDEBAR_LABELS[SIDEBAR_ITEMS.LETTER_GENERATION], 'Letters');
assert.match(source('components/Sidebar.tsx'), /userRole === 'Student' && STUDENT_SIDEBAR_LABELS\[item\.id\]/);

// File Submission is for handing in files only; letters live under Letters
const files = source('components/StudentFileSubmission.tsx');
assert.doesNotMatch(files, /Letters from the office|getMyLetterRequests|LetterView|OfficeToolViews/);
assert.match(files, /params\.get\('tab'\) === 'letters'\) return <Navigate to=\{APP_ROUTES\.lettersMine\} replace \/>/, 'old letter links open My letters');

const letters = source('components/StudentLetterGeneration.tsx');
assert.match(letters, /<PageHeader title="Letters" \/>/);
assert.match(letters, /`My letters \(\$\{letters\.length\}\)`/);
assert.doesNotMatch(letters + source('components/IssuedLetters.tsx') + source('components/StudentLetterRequestForm.tsx'), /My requests/i);

// a student opening an appointment letter link lands on My letters
assert.match(source('App.tsx'), /fileLetterMatch && isStudentWorkspace \? \(\s*<Navigate to=\{APP_ROUTES\.lettersMine\} replace \/>/);

console.log('Student letters: one place, under Letters');
