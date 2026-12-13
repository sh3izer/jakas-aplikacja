/**
 * Reminders (supplements, training, …) and "goal not reached" alerts.
 *
 * Pure logic shared by the app and the server function that sends the push
 * notifications (netlify/functions/reminders-cron.mts). Times are local
 * wall-clock times in the user's time zone ("20:00" stays 20:00 after DST).
 */

/** 1 = Monday … 7 = Sunday (ISO). */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Repeat =
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: Weekday[] }
  | { kind: 'once'; date: string }; // YYYY-MM-DD

export interface Reminder {
  id: string;
  title: string;
  note?: string;
  /** "HH:MM", 24 h */
  time: string;
  repeat: Repeat;
  enabled: boolean;
}

export type GoalAlertKind = 'protein' | 'kcal';

export interface GoalAlert {
  kind: GoalAlertKind;
  enabled: boolean;
  time: string;
}

export interface DayTotals {
  date: string;
  kcal: number;
  protein: number;
}

/** Everything the server needs for one phone. Written only by the app. */
export interface ReminderState {
  tz: string;
  reminders: Reminder[];
  goalAlerts: GoalAlert[];
  targets: { kcal: number; protein: number };
  /** Totals logged today (sent by the app whenever the diary changes). */
  day: DayTotals | null;
  /** reminder id → date it was ticked off as done */
  done: Record<string, string>;
}

export const WEEKDAY_SHORT: Record<Weekday, string> = { 1: 'Pn', 2: 'Wt', 3: 'Śr', 4: 'Cz', 5: 'Pt', 6: 'So', 7: 'Nd' };
export const ALL_WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 7];
export const DEFAULT_GOAL_ALERTS: GoalAlert[] = [
  { kind: 'protein', enabled: false, time: '20:00' },
  { kind: 'kcal', enabled: false, time: '20:00' },
];
export const GOAL_ALERT_LABEL: Record<GoalAlertKind, string> = {
  protein: 'Białko poniżej celu',
  kcal: 'Kalorie poniżej celu',
};

/** A missed cron run still delivers the reminder, but not hours later. */
export const CATCH_UP_MINUTES = 20;
export const MAX_REMINDERS = 60;
export const MAX_TITLE = 60;
export const MAX_NOTE = 140;

/** Accepts "20:00", "20.00", "2000", "7", "7:5" → "HH:MM", otherwise null. */
export function parseTime(raw: string): string | null {
  const m = /^\s*(\d{1,2})(?:\s*[:.,h ]\s*(\d{1,2})|(\d{2}))?\s*$/.exec(raw);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export const timeToMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export interface LocalNow {
  date: string; // YYYY-MM-DD
  weekday: Weekday;
  minutes: number; // since local midnight
}

/** Wall-clock date/time in `tz` (falls back to UTC for an unknown zone). */
export function localNow(now: Date, tz: string): LocalNow {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  }
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(now)) p[x.type] = x.value;
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1;
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: (wd || 1) as Weekday, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** ISO weekday of a YYYY-MM-DD date. */
export function weekdayOf(date: string): Weekday {
  const d = new Date(date + 'T12:00:00Z').getUTCDay();
  return (d === 0 ? 7 : d) as Weekday;
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function occursOn(r: Reminder, date: string): boolean {
  if (!r.enabled) return false;
  switch (r.repeat.kind) {
    case 'daily':
      return true;
    case 'weekdays':
      return r.repeat.days.includes(weekdayOf(date));
    case 'once':
      return r.repeat.date === date;
  }
}

/** A one-time reminder whose moment has passed. */
export function isExpired(r: Reminder, now: LocalNow): boolean {
  if (r.repeat.kind !== 'once') return false;
  return r.repeat.date < now.date || (r.repeat.date === now.date && timeToMinutes(r.time) + CATCH_UP_MINUTES < now.minutes);
}

/** Next date (today or later, within 8 days) the reminder fires, or null. */
export function nextOccurrence(r: Reminder, now: LocalNow): string | null {
  for (let i = 0; i < 8; i++) {
    const date = addDays(now.date, i);
    if (!occursOn(r, date)) continue;
    if (i === 0 && timeToMinutes(r.time) < now.minutes) continue;
    return date;
  }
  return null;
}

export function describeRepeat(r: Reminder, today: string): string {
  const rp = r.repeat;
  if (rp.kind === 'daily') return 'Codziennie';
  if (rp.kind === 'weekdays') {
    const days = [...rp.days].sort();
    if (days.length === 7) return 'Codziennie';
    if (days.join() === '1,2,3,4,5') return 'Pn–Pt';
    if (days.join() === '6,7') return 'Weekendy';
    return days.map((d) => WEEKDAY_SHORT[d]).join(', ');
  }
  if (rp.date === today) return 'Dziś';
  if (rp.date === addDays(today, 1)) return 'Jutro';
  const [y, m, d] = rp.date.split('-');
  return `${d}.${m}${y === today.slice(0, 4) ? '' : `.${y}`}`;
}

/** Reminders for `date`, sorted by time. */
export function remindersOn(list: Reminder[], date: string): Reminder[] {
  return list.filter((r) => occursOn(r, date)).sort((a, b) => a.time.localeCompare(b.time));
}

// ---- validation (server trusts nothing) ----

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function cleanReminder(v: unknown): Reminder | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id, 40);
  const title = str(o.title, MAX_TITLE);
  const time = typeof o.time === 'string' ? parseTime(o.time) : null;
  if (!/^[\w-]{1,40}$/.test(id) || !title || !time) return null;
  const rp = o.repeat as Record<string, unknown> | undefined;
  let repeat: Repeat;
  if (rp?.kind === 'daily') repeat = { kind: 'daily' };
  else if (rp?.kind === 'weekdays' && Array.isArray(rp.days)) {
    const days = [...new Set(rp.days.filter((d): d is Weekday => Number.isInteger(d) && d >= 1 && d <= 7))].sort() as Weekday[];
    if (!days.length) return null;
    repeat = { kind: 'weekdays', days };
  } else if (rp?.kind === 'once' && isDate(rp.date)) repeat = { kind: 'once', date: rp.date };
  else return null;
  const note = str(o.note, MAX_NOTE);
  return { id, title, ...(note ? { note } : {}), time, repeat, enabled: o.enabled !== false };
}

function validTz(tz: unknown): string {
  if (typeof tz !== 'string' || tz.length > 64) return 'Europe/Warsaw';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'Europe/Warsaw';
  }
}

const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);

export function cleanState(v: unknown): ReminderState | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const reminders = (Array.isArray(o.reminders) ? o.reminders : []).map(cleanReminder).filter((r): r is Reminder => !!r).slice(0, MAX_REMINDERS);
  const goalAlerts = DEFAULT_GOAL_ALERTS.map((d) => {
    const g = (Array.isArray(o.goalAlerts) ? o.goalAlerts : []).find((x) => x && typeof x === 'object' && (x as GoalAlert).kind === d.kind) as Partial<GoalAlert> | undefined;
    return { kind: d.kind, enabled: g?.enabled === true, time: (typeof g?.time === 'string' && parseTime(g.time)) || d.time };
  });
  const t = (o.targets ?? {}) as Record<string, unknown>;
  const day = o.day as Record<string, unknown> | null | undefined;
  const done: Record<string, string> = {};
  if (o.done && typeof o.done === 'object') {
    for (const [k, d] of Object.entries(o.done as Record<string, unknown>)) if (reminders.some((r) => r.id === k) && isDate(d)) done[k] = d;
  }
  return {
    tz: validTz(o.tz),
    reminders,
    goalAlerts,
    targets: { kcal: num(t.kcal, 20000), protein: num(t.protein, 1000) },
    day: day && isDate(day.date) ? { date: day.date, kcal: num(day.kcal, 50000), protein: num(day.protein, 5000) } : null,
    done,
  };
}

// ---- what to send now ----

export interface PushMessage {
  /** Unique per occurrence — the server remembers it so nothing is sent twice. */
  key: string;
  title: string;
  body: string;
  tag: string;
  url: string;
}

const fmt = (n: number) => String(Math.round(n));

/**
 * Notifications due at `now`. `sent` holds keys already delivered; a reminder
 * ticked off as done today is skipped, and so is a goal that has been reached.
 */
export function dueMessages(state: ReminderState, now: Date, sent: Set<string>): PushMessage[] {
  const local = localNow(now, state.tz);
  const out: PushMessage[] = [];
  const due = (time: string) => {
    const diff = local.minutes - timeToMinutes(time);
    return diff >= 0 && diff <= CATCH_UP_MINUTES;
  };
  for (const r of state.reminders) {
    if (!occursOn(r, local.date) || !due(r.time) || state.done[r.id] === local.date) continue;
    const key = `r:${r.id}:${local.date}`;
    if (sent.has(key)) continue;
    out.push({ key, title: r.title, body: r.note || `Przypomnienie · ${r.time}`, tag: `r-${r.id}`, url: '/?tab=reminders' });
  }
  const today = state.day?.date === local.date ? state.day : { date: local.date, kcal: 0, protein: 0 };
  for (const g of state.goalAlerts) {
    if (!g.enabled || !due(g.time)) continue;
    const key = `g:${g.kind}:${local.date}`;
    if (sent.has(key)) continue;
    const goal = state.targets[g.kind];
    const eaten = today[g.kind];
    if (!goal || eaten >= goal) continue;
    const unit = g.kind === 'protein' ? 'g' : 'kcal';
    out.push({
      key,
      title: g.kind === 'protein' ? 'Brakuje białka' : 'Brakuje kalorii',
      body: `Dziś ${fmt(eaten)} / ${fmt(goal)} ${unit} — brakuje ${fmt(goal - eaten)} ${unit}.${eaten === 0 ? ' (Nic nie wpisano?)' : ''}`,
      tag: `g-${g.kind}`,
      url: '/',
    });
  }
  return out;
}
