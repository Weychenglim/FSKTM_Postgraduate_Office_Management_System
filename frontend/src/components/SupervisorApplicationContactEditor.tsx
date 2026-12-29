import React, { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import type { SupervisorStudentParticularsData } from '../types/supervisorSectionA';
import { updateSupervisorApplicationContact } from '../services/supervisorSectionAApi';
import { fieldErrors } from '../services/apiClient';
import { IDENTITY_OPTIONS, identityChanged, identityNumberLabel, switchIdentityType, type StudentIdentity } from '../utils/studentIdentity';
import { PortalButton, PortalConfirmModal } from './PortalPrimitives';
import { useRecordDraft } from './RecordDraft';
import { SelectMenu } from './SelectMenu';

const identityOf = ({ identityType, identityNumber }: SupervisorStudentParticularsData): StudentIdentity => ({ identityType, identityNumber });

export function SupervisorApplicationContactEditor({ particulars, onSaved, onEditingChange, disabled = false }: {
  particulars: SupervisorStudentParticularsData;
  onSaved: (particulars: SupervisorStudentParticularsData) => void;
  onEditingChange: (editing: boolean) => void;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(particulars.phone);
  const [address, setAddress] = useState(particulars.address);
  const [identity, setIdentity] = useState(() => identityOf(particulars));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const newIdentity = identityChanged(identity, particulars);
  const dirty = phone !== particulars.phone || address !== particulars.address || newIdentity;
  useRecordDraft(editing && dirty, saving);
  const close = () => { setEditing(false); onEditingChange(false); };
  const discard = () => {
    if (saving || disabled) return;
    setPhone(particulars.phone); setAddress(particulars.address); setIdentity(identityOf(particulars));
    setError(''); setErrors({}); setDiscardOpen(false); close();
  };
  const requestClose = () => {
    if (saving || disabled) return;
    if (dirty) setDiscardOpen(true); else discard();
  };
  const save = async () => {
    if (saving || disabled) return;
    setSaving(true); setError(''); setErrors({});
    try {
      const result = await updateSupervisorApplicationContact({ phone, address, ...(newIdentity ? identity : {}) });
      onSaved(result.studentParticulars);
      setSaved(true); close();
    } catch (reason) {
      const errors = fieldErrors(reason);
      setErrors(errors);
      setError(errors.phone || errors.address || errors.identityType || errors.identityNumber ? '' : reason instanceof Error ? reason.message : 'Contact details could not be saved. Try again.');
    } finally { setSaving(false); }
  };
  const details = [
    [identityNumberLabel(particulars.identityType), particulars.identityNumber],
    ['Phone', particulars.phone], ['Address', particulars.address],
  ];
  const hasDetails = particulars.identityType || details.some(([, value]) => value?.trim());
  if (!editing) return <div className="flex flex-wrap items-center justify-between gap-4">
    <div>
      <h4 className="text-sm font-semibold text-brand-navy">Identity and contact details</h4>
      {!hasDetails && <p className="mt-1 text-sm text-slate-600">Add your NRIC or passport number, phone number and address.</p>}
      {saved && <p role="status" className="mt-1 text-xs text-emerald-700">Student profile updated.</p>}
    </div>
    <PortalButton icon={hasDetails ? Pencil : Plus} disabled={disabled} onClick={() => {
      setPhone(particulars.phone); setAddress(particulars.address); setIdentity(identityOf(particulars)); setError(''); setErrors({}); setSaved(false);
      setEditing(true); onEditingChange(true);
    }}>{hasDetails ? 'Edit details' : 'Add details'}</PortalButton>
    {hasDetails && <dl className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {details.map(([label, value]) => <div key={label}>
        <dt className="card-label">{label}</dt>
        <dd className="mt-1 whitespace-pre-wrap text-sm font-medium text-slate-900 [overflow-wrap:anywhere]">{value?.trim() || <span className="font-normal text-slate-500">Not added</span>}</dd>
      </div>)}
    </dl>}
  </div>;
  return <fieldset disabled={saving || disabled} className="min-w-0 space-y-4">
    <legend className="text-sm font-semibold text-brand-navy">Identity and contact details</legend>
    <PortalConfirmModal isOpen={discardOpen} title="Discard contact changes?"
      message="Your unsaved contact and identity changes will be discarded. Other application writing will be kept."
      confirmLabel="Discard changes" cancelLabel="Keep editing" onConfirm={discard} onCancel={() => setDiscardOpen(false)} />
    <p className="text-xs text-slate-500">Saving updates your student profile.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <label className="card-label block" htmlFor="application-identity-type">Identity type</label>
        <SelectMenu id="application-identity-type" aria-label="Identity type" value={identity.identityType} options={IDENTITY_OPTIONS.map(option => option.value ? option : { ...option, label: 'Select identity type' })} disabled={saving || disabled}
          onChange={type => { setIdentity(switchIdentityType(type, identityOf(particulars))); setErrors({}); }} aria-invalid={Boolean(errors.identityType)} aria-describedby={errors.identityType ? 'application-identity-type-error' : undefined} />
        {errors.identityType ? <p id="application-identity-type-error" role="alert" className="text-xs text-rose-700">{errors.identityType}</p> : null}
      </div>
      <div className="space-y-2">
        <label className="card-label block" htmlFor="application-identity-number">{identityNumberLabel(identity.identityType)}</label>
        <input id="application-identity-number" type="text" autoComplete="off" className="form-control form-control-md" maxLength={32} value={identity.identityNumber}
          disabled={!identity.identityType} placeholder={identity.identityType === 'NRIC' ? 'e.g. 990101-14-5678' : identity.identityType === 'PASSPORT' ? 'e.g. A12345678' : 'Select an identity type first'}
          onChange={event => setIdentity({ ...identity, identityNumber: event.target.value })} aria-invalid={Boolean(errors.identityNumber)} aria-describedby={errors.identityNumber ? 'application-identity-number-error' : undefined}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void save(); } }} />
        {errors.identityNumber ? <p id="application-identity-number-error" role="alert" className="text-xs text-rose-700">{errors.identityNumber}</p> : null}
      </div>
      <div className="space-y-2">
        <label className="card-label block" htmlFor="application-phone">Phone</label>
        <input id="application-phone" type="tel" autoComplete="tel" className="form-control form-control-md" maxLength={32} value={phone}
          onChange={event => setPhone(event.target.value)} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'application-phone-error' : undefined}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void save(); } }} />
        {errors.phone ? <p id="application-phone-error" role="alert" className="text-xs text-rose-700">{errors.phone}</p> : null}
      </div>
      <div className="space-y-2">
        <label className="card-label block" htmlFor="application-address">Address</label>
        <textarea id="application-address" autoComplete="street-address" className="form-control form-control-md" rows={2} maxLength={2000} value={address}
          onChange={event => setAddress(event.target.value)} aria-invalid={Boolean(errors.address)} aria-describedby={errors.address ? 'application-address-error' : undefined} />
        {errors.address ? <p id="application-address-error" role="alert" className="text-xs text-rose-700">{errors.address}</p> : null}
      </div>
    </div>
    {error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null}
    <div className="flex flex-wrap gap-2">
      <PortalButton variant="primary" isLoading={saving} onClick={() => void save()}>Save changes</PortalButton>
      <PortalButton onClick={requestClose}>Cancel</PortalButton>
    </div>
  </fieldset>;
}
