import assert from 'node:assert/strict';
import { identityChanged, identityNumberLabel, identityTypeLabel, switchIdentityType, type StudentIdentity } from './studentIdentity';

const saved: StudentIdentity = { identityType: 'NRIC', identityNumber: '990101-14-5678' };

assert.deepEqual(switchIdentityType('PASSPORT', saved), { identityType: 'PASSPORT', identityNumber: '' });
assert.deepEqual(switchIdentityType('', saved), { identityType: '', identityNumber: '' });
assert.deepEqual(switchIdentityType('NRIC', saved), saved, 'going back brings the saved number back');

assert.equal(identityChanged({ ...saved }, saved), false);
assert.equal(identityChanged({ ...saved, identityNumber: ' 990101-14-5678 ' }, saved), false);
assert.equal(identityChanged(switchIdentityType('PASSPORT', saved), saved), true);

assert.equal(identityTypeLabel(''), '');
assert.equal(identityTypeLabel('PASSPORT'), 'Passport');
assert.equal(identityNumberLabel(''), 'NRIC / passport number');

console.log('student identity tests passed');
