import { ApplicationRequiredMark, supervisorReviewTypography } from './SupervisorSectionAFormSections';
import React, { useCallback, useEffect, useState, useId } from 'react';
import type { SupervisorResearchIntent } from '../types/supervisorResearchIntent';
import { RESEARCH_INTENT_FIELDS, type ResearchIntentField } from '../utils/supervisorResearchIntent';
import { getSupervisorApplicationResearchIntent } from '../services/supervisorResearchIntentApi';
import { PortalCard } from './PortalPrimitives';
import { LoadingState, ErrorState } from './StateViews';
import {BookOpenText} from 'lucide-react';
import {IconHeading} from './IconHeading';
import {AppointmentIcon} from './AppointmentPrimitives';
import {SupervisorRequestDisclosure} from './SupervisorRequestFields';
import { appointmentDetailTypography as typography } from './AppointmentPrimitives';

export function SupervisorResearchIntentEditor({ value, onChange, disabled = false, error }: {
  value: SupervisorResearchIntent; onChange: (value: SupervisorResearchIntent) => void; disabled?: boolean;
  error?: { field?: ResearchIntentField; message: string } | null;
}) {
  return <>{['Background and purpose', 'Questions and objectives', 'Research plan'].map((group, index) => <section key={group} id={index === 0 ? 'research-intent-fields' : undefined} tabIndex={-1} aria-labelledby={`intent-group-${index}`} className="application-section min-w-0 scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 space-y-5">
      <h3 id={`intent-group-${index}`} className={typography.heading}>{group}</h3>
      {index === 0 ? <p className="card-description">Complete each section of your research plan.</p> : null}
      {index === 0 && error && !error.field ? <p role="alert" className="text-xs text-rose-700">{error.message}</p> : null}
      <fieldset disabled={disabled} className="min-w-0 space-y-5">
      <legend className="sr-only">{group}</legend>
      {RESEARCH_INTENT_FIELDS.filter(field => field.group === group).map(({ key, label, help }) => <div key={key} className="min-w-0 space-y-2">
        <label htmlFor={`research-intent-${key}`} className="card-label block">{label} <ApplicationRequiredMark /></label>
        <p id={`research-intent-${key}-help`} className="card-description">{help}</p>
        <textarea id={`research-intent-${key}`} rows={5} maxLength={10000} value={value[key]} required aria-required="true"
          aria-invalid={error?.field === key} aria-describedby={`research-intent-${key}-help${error?.field === key ? ` research-intent-${key}-error` : ''}`}
          className="form-control form-control-md" onChange={event => onChange({ ...value, [key]: event.target.value })} />
        {error?.field === key ? <p id={`research-intent-${key}-error`} role="alert" className="text-xs text-rose-700">{error.message}</p> : null}
        <p className="text-right text-xs text-slate-500">{value[key].length.toLocaleString()} / 10,000 characters</p>
      </div>)}
    </fieldset></section>)}</>;
}

export function SupervisorResearchIntentText({ record }: { record: Partial<SupervisorResearchIntent> }) {
  return <dl className="space-y-6">{RESEARCH_INTENT_FIELDS.map(({ key, label }) => <div key={key} className="min-w-0">
    <dt className={typography.label}>{label}</dt>
    <dd className={`${typography.body} mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]`}>{record[key] || 'Not recorded'}</dd>
  </div>)}</dl>;
}

const intentGroups = ['Background and purpose', 'Questions and objectives', 'Research plan'] as const;

function ResearchIntentPanel({record, group, profileView, review = false, open, onToggle}: {
  record: Partial<SupervisorResearchIntent>; group: typeof intentGroups[number]; profileView?: boolean; review?: boolean;
  open?: boolean; onToggle?: React.ToggleEventHandler<HTMLDetailsElement>;
}) {
  const label = review ? supervisorReviewTypography.label : profileView ? 'text-base font-semibold leading-6 text-brand-navy' : 'text-xs font-semibold leading-5 text-slate-700';
  const body = review ? supervisorReviewTypography.body : profileView ? 'text-[15px] font-normal leading-7 text-slate-700' : 'text-sm font-normal leading-7 text-slate-900';
  return <SupervisorRequestDisclosure title={group} variant="panel" open={open} onToggle={onToggle}>
    <dl className="divide-y divide-slate-200">
      {RESEARCH_INTENT_FIELDS.filter(field => field.group === group).map(({key,label: fieldLabel}) =>
        <div key={key} className={profileView ? 'min-w-0 space-y-2.5 py-5' : 'min-w-0 space-y-1 py-3'}>
          <dt className={label}>{profileView && key === 'timeline' ? 'Research timeline' : fieldLabel}</dt>
          <dd className={`whitespace-pre-wrap ${body} [overflow-wrap:anywhere]`}>{record[key] || 'Not recorded'}</dd>
        </div>)}
    </dl>
  </SupervisorRequestDisclosure>;
}

export function SupervisorResearchIntentReview({record}: {record: Partial<SupervisorResearchIntent>}) {
  return <div className="space-y-3 [&_summary]:text-base">
    {intentGroups.map(group => <ResearchIntentPanel key={group} group={group} record={record} review/>)}
  </div>;
}

function SubmittedResearchIntentGroups({record, titleId, headingAs, profileView}: {
  record: Partial<SupervisorResearchIntent>; titleId: string; headingAs: 'h2' | 'h3'; profileView?: boolean;
}) {
  const Heading=headingAs;
  const [openGroups, setOpenGroups] = useState<string[]>(profileView ? [] : [intentGroups[0]]);
  const allOpen = openGroups.length === intentGroups.length;
  return <div>
    <div className={`${profileView ? 'mb-6' : 'mb-3'} flex flex-wrap items-center justify-between gap-2`}>
      <IconHeading as={Heading} titleId={titleId} title={profileView ? 'Current research plan' : 'Research Intent'} titleClassName={headingAs==='h2' ? 'text-base font-semibold text-brand-navy' : 'text-sm font-semibold text-brand-navy'} icon={headingAs==='h2' ? <AppointmentIcon icon={BookOpenText} tone="info"/> : undefined}/>
      <button type="button" className="min-h-11 rounded-lg border border-slate-200 px-3 text-[11px] font-extrabold uppercase tracking-wider text-blue-700 hover:border-blue-200 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-600"
        onClick={()=>setOpenGroups(allOpen ? [] : [...intentGroups])}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
    </div>
    <div className={profileView ? 'space-y-3' : 'space-y-2'}>
      {intentGroups.map(group => <ResearchIntentPanel key={group} group={group} record={record} profileView={profileView}
        open={openGroups.includes(group)} onToggle={event => {
          const open = event.currentTarget.open;
          setOpenGroups(current => {
            if (current.includes(group) === open) return current;
            return open ? [...current, group] : current.filter(value => value !== group);
          });
        }}/>)}
    </div>
  </div>;
}

export function SupervisorResearchIntentSection({ record, loading, error, onRetry, embedded = false, headingAs = 'h3', profileView }: {
  record: Partial<SupervisorResearchIntent> | null; loading?: boolean; error?: string | null; onRetry?: () => void; embedded?: boolean; headingAs?: 'h2' | 'h3';
  profileView?: boolean;
}) {
  const titleId=useId();
  const Heading=headingAs;
  const content=<section aria-labelledby={titleId} className="space-y-3">
    {!embedded || !record || loading || error ? <Heading id={titleId} className={embedded ? 'text-sm font-semibold text-brand-navy' : typography.heading}>Research Intent</Heading> : null}
    {loading ? <LoadingState message="Loading submitted Research Intent…" className="py-4" /> : error ? <ErrorState message={error} onRetry={onRetry} className="py-4" /> : record ? embedded ? <SubmittedResearchIntentGroups record={record} titleId={titleId} headingAs={headingAs} profileView={profileView}/> : <SupervisorResearchIntentText record={record} /> : <p className="text-xs leading-relaxed text-slate-600">No Research Intent was recorded for this application. This information is unavailable for historical applications and Office-initiated replacements.</p>}
  </section>;
  return embedded ? content : <PortalCard padding="lg">{content}</PortalCard>;
}

/** Sensitive text is requested only for the exact authorised detail, never list DTOs. */
export function SubmittedSupervisorResearchIntent({ applicationId, embedded = false, headingAs = 'h3' }: { applicationId: number | string; embedded?: boolean; headingAs?: 'h2' | 'h3' }) {
  const key = String(applicationId);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; record: SupervisorResearchIntent | null; loading: boolean; error: string | null }>({ key, record: null, loading: true, error: null });
  const onRetry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let current = true;
    setState({ key, record: null, loading: true, error: null });
    getSupervisorApplicationResearchIntent(key).then(response => {
      if (current) setState({ key, record: response.researchIntent, loading: false, error: null });
    }).catch(reason => {
      if (current) setState({ key, record: null, loading: false, error: reason instanceof Error ? reason.message : 'Submitted Research Intent could not be loaded.' });
    });
    return () => { current = false; };
  }, [key, attempt]);
  const visible = state.key === key ? state : { record: null, loading: true, error: null };
  return <SupervisorResearchIntentSection embedded={embedded} headingAs={headingAs} record={visible.record} loading={visible.loading} error={visible.error} onRetry={onRetry} />;
}
