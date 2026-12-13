import { cleanReminder, cleanState, describeRepeat, dueMessages, isExpired, localNow, nextOccurrence, parseTime, type Reminder, type ReminderState } from '../core/reminders';

const r = (over: Partial<Reminder> = {}): Reminder => ({ id: 'r1', title: 'Kreatyna', time: '20:00', repeat: { kind: 'daily' }, enabled: true, ...over });
const state = (over: Partial<ReminderState> = {}): ReminderState => ({
  tz: 'Europe/Warsaw',
  reminders: [r()],
  goalAlerts: [{ kind: 'protein', enabled: false, time: '20:00' }, { kind: 'kcal', enabled: false, time: '20:00' }],
  targets: { kcal: 2000, protein: 120 },
  day: null,
  done: {},
  ...over,
});
// 2026-12-14 is a Monday. Warsaw is UTC+1 in winter, UTC+2 in summer.
const at = (iso: string) => new Date(iso);

describe('parseTime', () => {
  it.each([['20:00', '20:00'], ['7', '07:00'], ['2000', '20:00'], ['7.30', '07:30'], ['7:5', '07:05'], [' 9 15 ', '09:15']])('%s → %s', (a, b) => expect(parseTime(a)).toBe(b));
  it.each(['24:00', '12:60', 'abc', '', '123456'])('rejects %s', (a) => expect(parseTime(a)).toBeNull());
});

describe('localNow', () => {
  it('uses the zone, incl. DST', () => {
    expect(localNow(at('2026-12-14T19:00:00Z'), 'Europe/Warsaw')).toEqual({ date: '2026-12-14', weekday: 1, minutes: 20 * 60 });
    expect(localNow(at('2026-07-01T18:00:00Z'), 'Europe/Warsaw').minutes).toBe(20 * 60);
    expect(localNow(at('2026-12-14T23:30:00Z'), 'Europe/Warsaw')).toMatchObject({ date: '2026-12-15', weekday: 2 });
  });
  it('falls back to UTC for an unknown zone', () => {
    expect(localNow(at('2026-12-14T19:00:00Z'), 'Mars/Base').minutes).toBe(19 * 60);
  });
});

describe('dueMessages', () => {
  it('sends a daily reminder at its time, once', () => {
    expect(dueMessages(state(), at('2026-12-14T18:59:00Z'), new Set())).toEqual([]);
    const m = dueMessages(state(), at('2026-12-14T19:00:00Z'), new Set());
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ key: 'r:r1:2026-12-14', title: 'Kreatyna', body: 'Przypomnienie · 20:00' });
    expect(dueMessages(state(), at('2026-12-14T19:01:00Z'), new Set([m[0].key]))).toEqual([]);
  });
  it('catches up a missed run, but not hours later', () => {
    expect(dueMessages(state(), at('2026-12-14T19:15:00Z'), new Set())).toHaveLength(1);
    expect(dueMessages(state(), at('2026-12-14T19:40:00Z'), new Set())).toHaveLength(0);
  });
  it('respects weekdays, once, disabled and done', () => {
    const wd = state({ reminders: [r({ repeat: { kind: 'weekdays', days: [2, 4] } })] });
    expect(dueMessages(wd, at('2026-12-14T19:00:00Z'), new Set())).toHaveLength(0); // Monday
    expect(dueMessages(wd, at('2026-12-15T19:00:00Z'), new Set())).toHaveLength(1); // Tuesday
    const once = state({ reminders: [r({ time: '07:00', repeat: { kind: 'once', date: '2026-12-15' } })] });
    expect(dueMessages(once, at('2026-12-14T06:00:00Z'), new Set())).toHaveLength(0);
    expect(dueMessages(once, at('2026-12-15T06:00:00Z'), new Set())).toHaveLength(1);
    expect(dueMessages(state({ reminders: [r({ enabled: false })] }), at('2026-12-14T19:00:00Z'), new Set())).toHaveLength(0);
    expect(dueMessages(state({ done: { r1: '2026-12-14' } }), at('2026-12-14T19:00:00Z'), new Set())).toHaveLength(0);
    expect(dueMessages(state({ done: { r1: '2026-12-13' } }), at('2026-12-14T19:00:00Z'), new Set())).toHaveLength(1);
  });
  it('goal alerts fire only below the goal', () => {
    const s = (day: ReminderState['day']) => state({ reminders: [], goalAlerts: [{ kind: 'protein', enabled: true, time: '20:00' }, { kind: 'kcal', enabled: true, time: '21:00' }], day });
    const m = dueMessages(s({ date: '2026-12-14', kcal: 1500, protein: 80 }), at('2026-12-14T19:00:00Z'), new Set());
    expect(m).toEqual([expect.objectContaining({ key: 'g:protein:2026-12-14', title: 'Brakuje białka', body: 'Dziś 80 / 120 g — brakuje 40 g.' })]);
    expect(dueMessages(s({ date: '2026-12-14', kcal: 1500, protein: 130 }), at('2026-12-14T19:00:00Z'), new Set())).toEqual([]);
    // totals from yesterday count as nothing logged today
    const old = dueMessages(s({ date: '2026-12-13', kcal: 2500, protein: 150 }), at('2026-12-14T20:00:00Z'), new Set());
    expect(old).toEqual([expect.objectContaining({ key: 'g:kcal:2026-12-14', body: 'Dziś 0 / 2000 kcal — brakuje 2000 kcal. (Nic nie wpisano?)' })]);
  });
});

describe('display helpers', () => {
  const now = localNow(at('2026-12-14T12:00:00Z'), 'Europe/Warsaw');
  it('describes repeat', () => {
    expect(describeRepeat(r(), '2026-12-14')).toBe('Codziennie');
    expect(describeRepeat(r({ repeat: { kind: 'weekdays', days: [1, 2, 3, 4, 5] } }), '2026-12-14')).toBe('Pn–Pt');
    expect(describeRepeat(r({ repeat: { kind: 'weekdays', days: [3, 1] } }), '2026-12-14')).toBe('Pn, Śr');
    expect(describeRepeat(r({ repeat: { kind: 'once', date: '2026-12-15' } }), '2026-12-14')).toBe('Jutro');
    expect(describeRepeat(r({ repeat: { kind: 'once', date: '2027-01-02' } }), '2026-12-14')).toBe('02.01.2027');
  });
  it('next occurrence and expiry', () => {
    expect(nextOccurrence(r(), now)).toBe('2026-12-14');
    expect(nextOccurrence(r({ time: '08:00' }), now)).toBe('2026-12-15');
    expect(isExpired(r({ time: '08:00', repeat: { kind: 'once', date: '2026-12-14' } }), now)).toBe(true);
    expect(isExpired(r({ repeat: { kind: 'once', date: '2026-12-14' } }), now)).toBe(false);
  });
});

describe('validation', () => {
  it('cleans reminders', () => {
    expect(cleanReminder({ id: 'a1', title: '  Omega 3 ', time: '8', repeat: { kind: 'weekdays', days: [3, 3, 9, 1] } })).toEqual({ id: 'a1', title: 'Omega 3', time: '08:00', repeat: { kind: 'weekdays', days: [1, 3] }, enabled: true });
    expect(cleanReminder({ id: 'a1', title: '', time: '8', repeat: { kind: 'daily' } })).toBeNull();
    expect(cleanReminder({ id: '../x', title: 'x', time: '8', repeat: { kind: 'daily' } })).toBeNull();
    expect(cleanReminder({ id: 'a', title: 'x', time: '8', repeat: { kind: 'once', date: 'jutro' } })).toBeNull();
  });
  it('cleans state', () => {
    const s = cleanState({ tz: 'Nowhere/X', reminders: [r(), { bad: 1 }], goalAlerts: [{ kind: 'protein', enabled: true, time: 'x' }], targets: { kcal: -5, protein: 120 }, day: { date: '2026-12-14', kcal: 100, protein: 'a' }, done: { r1: '2026-12-14', zz: '2026-12-14' } })!;
    expect(s.tz).toBe('Europe/Warsaw');
    expect(s.reminders).toHaveLength(1);
    expect(s.goalAlerts).toEqual([{ kind: 'protein', enabled: true, time: '20:00' }, { kind: 'kcal', enabled: false, time: '20:00' }]);
    expect(s.targets).toEqual({ kcal: 0, protein: 120 });
    expect(s.day).toEqual({ date: '2026-12-14', kcal: 100, protein: 0 });
    expect(s.done).toEqual({ r1: '2026-12-14' });
  });
});
