import type { StudentIdentityType } from '../types/student';

export const IDENTITY_OPTIONS: { value: StudentIdentityType; label: string }[] = [
  { value: '', label: 'Not recorded' },
  { value: 'NRIC', label: 'NRIC' },
  { value: 'PASSPORT', label: 'Passport' },
];

export const identityTypeLabel = (type: StudentIdentityType): string =>
  type === 'NRIC' ? 'NRIC' : type === 'PASSPORT' ? 'Passport' : '';

export const identityNumberLabel = (type: StudentIdentityType): string =>
  type === 'NRIC' ? 'NRIC number' : type === 'PASSPORT' ? 'Passport number' : 'NRIC / passport number';

export interface StudentIdentity {
  identityType: StudentIdentityType;
  identityNumber: string;
}

/** Choosing the other type empties the number; going back brings the saved one back. */
export const switchIdentityType = (type: StudentIdentityType, saved: StudentIdentity): StudentIdentity => ({
  identityType: type,
  identityNumber: type === saved.identityType ? saved.identityNumber : '',
});

export const identityChanged = (draft: StudentIdentity, saved: StudentIdentity): boolean =>
  draft.identityType !== saved.identityType || draft.identityNumber.trim() !== saved.identityNumber;
