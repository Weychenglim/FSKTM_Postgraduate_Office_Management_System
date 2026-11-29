import { parseDate } from '../src/utils/dateFields';
import { pickTime as pickWheelTime } from './pickerControls';

async function waitFor<T>(find: () => T | null | undefined | false, message: string): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const found = find();
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(message);
}

export function requiredPickerValue(id: string): string {
  return (document.getElementById(id)?.nextElementSibling as HTMLInputElement | null)?.value ?? '';
}

export async function pickDate(control: string | HTMLElement, value: string) {
  const trigger = typeof control === 'string' ? document.getElementById(control) : control;
  if (!trigger) throw new Error(`Missing date control ${control}`);
  const wanted = parseDate(value);
  if (!wanted) throw new Error(`Invalid fixture date ${value}`);
  trigger.click();
  const panel = await waitFor(() => document.getElementById(trigger.getAttribute('aria-controls') ?? ''), 'Date picker did not open');
  const target = () => panel.querySelector<HTMLButtonElement>(`[data-day="${value}"]:not([aria-disabled="true"])`);
  for (let attempt = 0; !target() && attempt < 120; attempt++) {
    const focused = await waitFor(() => panel.querySelector<HTMLButtonElement>('[data-day][tabindex="0"]'), 'Calendar has no current day');
    const current = parseDate(focused.dataset.day ?? '')!;
    const months = (wanted.year - current.year) * 12 + wanted.month - current.month;
    if (!months) break;
    focused.dispatchEvent(new KeyboardEvent('keydown', { key: months > 0 ? 'PageDown' : 'PageUp', shiftKey: Math.abs(months) >= 12, bubbles: true }));
    await waitFor(() => !focused.isConnected || focused.tabIndex === -1, 'Calendar did not move');
  }
  const day = target();
  if (!day) throw new Error(`Date ${value} is unavailable`);
  day.click();
  await waitFor(() => trigger.getAttribute('aria-expanded') === 'false', 'Date picker did not close');
}

export async function pickTime(id: string, value: string) {
  const trigger = document.getElementById(id);
  if (!trigger) throw new Error(`Missing time control ${id}`);
  await pickWheelTime(trigger, value);
}

export async function pickDateTime(id: string, value: string) {
  const [date, time] = value.split('T');
  await pickDate(id, date);
  await pickTime(`${id}-time`, time);
}
