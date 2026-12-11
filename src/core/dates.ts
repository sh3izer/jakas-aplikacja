/**
 * Calendar-day helpers. Days are stored as local "YYYY-MM-DD" strings so that
 * a meal eaten at 23:30 stays on that day regardless of timezone changes.
 */

export type DayKey = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function toDayKey(d: Date): DayKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDayKey(key: DayKey): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) throw new Error(`Invalid day key: ${key}`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

export function todayKey(now: Date = new Date()): DayKey {
  return toDayKey(now);
}

export function addDays(key: DayKey, delta: number): DayKey {
  const d = fromDayKey(key);
  d.setDate(d.getDate() + delta);
  return toDayKey(d);
}

export function addMonths(key: DayKey, delta: number): DayKey {
  const d = fromDayKey(key);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toDayKey(d);
}

export const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
export const MONTHS_NOM = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
export const WEEKDAYS_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
const WEEKDAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];

export function dayTitle(key: DayKey, today: DayKey = todayKey()): string {
  if (key === today) return 'Dziś';
  if (key === addDays(today, -1)) return 'Wczoraj';
  if (key === addDays(today, 1)) return 'Jutro';
  const d = fromDayKey(key);
  const w = WEEKDAYS[d.getDay()];
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export function daySubtitle(key: DayKey, today: DayKey = todayKey()): string {
  const d = fromDayKey(key);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === fromDayKey(today).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/**
 * 6x7 grid of day keys for a month view, weeks starting on Monday.
 * Days outside the month are included (to fill the grid) and flagged.
 */
export function monthGrid(anyDayInMonth: DayKey): { key: DayKey; inMonth: boolean }[] {
  const d = fromDayKey(anyDayInMonth);
  const first = new Date(d.getFullYear(), d.getMonth(), 1, 12);
  const offset = (first.getDay() + 6) % 7; // Monday = 0
  const start = toDayKey(first);
  const cells: { key: DayKey; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const key = addDays(start, i - offset);
    cells.push({ key, inMonth: fromDayKey(key).getMonth() === d.getMonth() });
  }
  return cells;
}

export function monthTitle(key: DayKey): string {
  const d = fromDayKey(key);
  return `${MONTHS_NOM[d.getMonth()]} ${d.getFullYear()}`;
}

/** Week (Mon..Sun) containing the day. */
export function weekOf(key: DayKey): DayKey[] {
  const d = fromDayKey(key);
  const offset = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(key, i - offset));
}
