import React, {useState} from 'react';
import type {AcademicSemester} from '../types/academicSemester';
import {effectiveSemesterStatus, formatSemesterLifecycle, isHistoricalSemester, operationalSemesterChoices} from '../utils/academicSemesters';
import {formatMalaysiaDate} from '../utils/malaysiaDateTime';
import {PortalSelect} from './PortalSelect';
import {StatusBadge, getStatusBadgeTone} from './PortalPrimitives';
import {OfficeSemesterHistoryDialog} from './OfficeSemesterHistoryDialog';

/** One presentation for Office working-semester controls; callers own eligibility. */
export function OfficeAcademicSemesterSelect({id, semesters, selectedId, disabled=false, onChange, label='Semester context', dateId=`${id}-dates`}: {
  id: string; semesters: AcademicSemester[]; selectedId: number | null; disabled?: boolean;
  onChange: (id: number) => void; label?: string; dateId?: string;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const {selected, current, history, groups} = operationalSemesterChoices(semesters, selectedId);
  const status = selected && effectiveSemesterStatus(selected);
  const showHistory = history.length > 1;
  const showReturn = current && selected && isHistoricalSemester(selected);
  const actionClass = 'rounded text-sm font-semibold text-brand-navy underline-offset-4 hover:underline focus-visible:outline-2 disabled:opacity-50';
  return <section aria-label={label}>
    <div className="capacity-semester-selection">
      <div className="capacity-semester-control">
        <label htmlFor={id} className="capacity-field-label">Academic semester</label>
        <PortalSelect id={id} className="form-control form-control-md" value={selected?.id ?? ''}
          aria-describedby={selected ? dateId : undefined} disabled={disabled || !groups.length}
          onChange={event => onChange(Number(event.target.value))}>
          <option value="" disabled hidden={!!selected}>{groups.length ? 'Select semester' : 'No available semesters'}</option>
          {groups.map(group => <optgroup key={group.label} label={group.label}>
            {group.semesters.map(semester => <option key={semester.id} value={semester.id}
              data-description={formatSemesterLifecycle(effectiveSemesterStatus(semester))}>{semester.label}</option>)}
          </optgroup>)}
        </PortalSelect>
        {selected && <p id={dateId} className="capacity-semester-dates">{formatMalaysiaDate(selected.startsOn)} – {formatMalaysiaDate(selected.endsOn)}</p>}
      </div>
      {status && <div className="capacity-semester-status" aria-label="Semester status"><StatusBadge tone={getStatusBadgeTone(status)}>{formatSemesterLifecycle(status)}</StatusBadge></div>}
    </div>
    {(showHistory || showReturn) && <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
      {showHistory && <button type="button" className={actionClass} aria-haspopup="dialog" disabled={disabled} onClick={() => setHistoryOpen(true)}>View past semesters</button>}
      {showReturn && <button type="button" className={actionClass} disabled={disabled} onClick={() => onChange(current.id)}>Return to current semester</button>}
    </div>}
    {historyOpen && showHistory && <OfficeSemesterHistoryDialog semesters={history} selectedId={selectedId}
      onClose={() => setHistoryOpen(false)} onSelect={id => {setHistoryOpen(false); if (!disabled && id !== selectedId) onChange(id);}}/>}
  </section>;
}
