import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const folder = resolve('src/components');
const hidden = readdirSync(folder)
  .filter(name => name.endsWith('.tsx') && !name.includes('.test.'))
  .flatMap(name => readFileSync(resolve(folder, name), 'utf8').split('\n')
    .filter(line => /\.catch\(\(\) => (?:!cancelled && )?(?:set\w+\(\[\]\)|\(?\[\]|\(\{)/.test(line))
    .map(line => `${name}: ${line.trim()}`));
assert.deepEqual(hidden, [], 'A list that fails to load must not look like an empty list');

const read = (name: string) => readFileSync(resolve(folder, `${name}.tsx`), 'utf8');
for (const name of ['MissingAppointmentLetters', 'UnfinishedLetters', 'AnnouncementManagement', 'FileRepository', 'LetterTypeEditor', 'FaqEntryPage', 'StaffAccountForm', 'StaffAccountDialogs']) {
  assert.match(read(name), /<ErrorState\s+compact/, `${name} says when its lists did not load`);
}
assert.match(read('StudentRegistry'), /could not be opened\. Please try again/, 'a server problem is not shown as a missing student');
assert.match(read('UploadNewDocument'), /\.catch\(notAdded\)/, 'the upload form says when the student could not be added');
assert.match(read('ActiveSemesterContext'), /failed \? 'The semester could not be loaded\.' : 'No active semester'/);
assert.equal((read('AnnouncementManagement').match(/if \(audienceMissing\(\)\) return;/g) ?? []).length, 2, 'publishing and saving a draft both wait for the audience');
console.log('Screens say when something did not load.');
