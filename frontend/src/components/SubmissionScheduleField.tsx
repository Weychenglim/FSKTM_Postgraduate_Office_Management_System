import { DateField, TimeField } from './DateFields';
import React from 'react';

/** One schedule value, with date-only import and explicit required clock time. */
export function SubmissionScheduleField({id,label,value,onChange}:{id:string;label:string;value:string;onChange:(value:string)=>void}) {
  const [date='',time='']=value.split('T');
  const change=(nextDate:string,nextTime:string)=>onChange(nextDate||nextTime?`${nextDate}T${nextTime}`:'');
  return <fieldset className="min-w-0 space-y-2"><legend className="font-semibold text-slate-900 mb-2">{label}</legend>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3">
      <div className="min-w-0"><label className="form-label block" htmlFor={`${id}-date`}>Date</label><DateField id={`${id}-date`} className="mt-2" required value={date} onChange={nextDate=>change(nextDate,time)}/></div>
      <div className="min-w-0"><label className="form-label block" htmlFor={`${id}-time`}>Time</label><TimeField id={`${id}-time`} className="mt-2" required value={time} onChange={nextTime=>change(date,nextTime)}/></div>
    </div>
  </fieldset>;
}
