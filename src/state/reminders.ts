/**
 * Reminders live on the phone (settings table, key `reminders.v1`). When
 * notifications are on, every change is also sent to the server that delivers
 * them, together with today's kcal/protein totals (for goal alerts).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { todayKey } from '../core/dates';
import { DEFAULT_GOAL_ALERTS, type GoalAlert, type Reminder, type ReminderState, addDays, cleanReminder } from '../core/reminders';
import { sumNutrients } from '../core/nutrition';
import { entryNutrients } from '../db/repo';
import { getRepo } from '../services/database';
import { hasPushSubscription, syncPush } from '../services/push';
import { useSettings } from './settings';
import { useDataVersion } from './store';

export interface RemindersData {
  loaded: boolean;
  reminders: Reminder[];
  goalAlerts: GoalAlert[];
  /** reminder id → day it was ticked off */
  done: Record<string, string>;
  /** Random id of this phone on the reminder server. */
  deviceId: string;
  /** Notifications turned on (and the phone registered on the server). */
  pushOn: boolean;
  /** Last sync problem, shown in the Reminders tab. */
  syncError: string | null;
}

const KEY = 'reminders.v1';
type Stored = Omit<RemindersData, 'loaded' | 'syncError'>;

function randomId(bytes = 16): string {
  const a = new Uint8Array(bytes);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(a);
  else for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const newReminderId = () => 'r' + randomId(6);

let data: RemindersData = { loaded: false, reminders: [], goalAlerts: DEFAULT_GOAL_ALERTS, done: {}, deviceId: '', pushOn: false, syncError: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let loading: Promise<void> | null = null;

/** Sync context provided by the app shell (access code + goals). */
let ctx: { code: string; targets: { kcal: number; protein: number } } = { code: '', targets: { kcal: 0, protein: 0 } };

export function loadReminders(): Promise<void> {
  loading ??= (async () => {
    const stored = await (await getRepo()).getSetting<Partial<Stored>>(KEY).catch(() => null);
    const today = todayKey();
    const reminders = (stored?.reminders ?? []).map(cleanReminder).filter((r): r is Reminder => !!r)
      // one-time reminders are dropped a week after their day
      .filter((r) => r.repeat.kind !== 'once' || r.repeat.date >= addDays(today, -7));
    const done: Record<string, string> = {};
    for (const [k, d] of Object.entries(stored?.done ?? {})) if (d >= addDays(today, -1) && reminders.some((r) => r.id === k)) done[k] = d;
    data = {
      loaded: true,
      reminders,
      goalAlerts: DEFAULT_GOAL_ALERTS.map((g) => ({ ...g, ...(stored?.goalAlerts ?? []).find((x) => x.kind === g.kind) })),
      done,
      deviceId: stored?.deviceId || randomId(),
      pushOn: !!stored?.pushOn,
      syncError: null,
    };
    if (!stored?.deviceId) await persist();
    emit();
  })();
  return loading;
}

async function persist() {
  const { loaded: _l, syncError: _e, ...rest } = data;
  await (await getRepo()).setSetting(KEY, rest);
}

export function getReminders(): RemindersData {
  return data;
}

export function useReminders(): RemindersData {
  useEffect(() => {
    loadReminders();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => data,
    () => data,
  );
}

export async function updateReminders(patch: Partial<Stored>, sync = true): Promise<void> {
  await loadReminders();
  data = { ...data, ...patch };
  emit();
  await persist();
  if (sync) scheduleSync();
}

export async function saveReminder(r: Reminder): Promise<void> {
  await loadReminders();
  const exists = data.reminders.some((x) => x.id === r.id);
  await updateReminders({ reminders: exists ? data.reminders.map((x) => (x.id === r.id ? r : x)) : [...data.reminders, r] });
}

export async function deleteReminder(id: string): Promise<void> {
  await loadReminders();
  const { [id]: _gone, ...done } = data.done;
  await updateReminders({ reminders: data.reminders.filter((x) => x.id !== id), done });
}

export async function toggleDone(id: string, day = todayKey()): Promise<void> {
  await loadReminders();
  const done = { ...data.done };
  if (done[id] === day) delete done[id];
  else done[id] = day;
  await updateReminders({ done });
}

/** Snapshot sent to the server. */
export async function reminderState(): Promise<ReminderState> {
  await loadReminders();
  const day = todayKey();
  let totals = { kcal: 0, protein: 0 };
  if (data.goalAlerts.some((g) => g.enabled)) {
    const entries = await (await getRepo()).entriesForDay(day);
    const v = sumNutrients(entries.map(entryNutrients)).values;
    totals = { kcal: Math.round(v.kcal), protein: Math.round(v.protein * 10) / 10 };
  }
  return {
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Warsaw',
    reminders: data.reminders,
    goalAlerts: data.goalAlerts,
    targets: ctx.targets,
    day: { date: day, ...totals },
    done: data.done,
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;

function scheduleSync(delay = 800) {
  if (!data.pushOn || !ctx.code) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    running = (running ?? Promise.resolve()).then(syncNow, syncNow);
  }, delay);
}

async function syncNow(): Promise<void> {
  if (!data.pushOn || !ctx.code) return;
  try {
    const r = await syncPush(ctx.code, data.deviceId, await reminderState());
    if (r === 'unregistered') {
      data = { ...data, pushOn: false, syncError: 'Powiadomienia zostały wyłączone na tym telefonie — włącz je ponownie.' };
      await persist();
    } else if (data.syncError) data = { ...data, syncError: null };
  } catch (e) {
    data = { ...data, syncError: e instanceof Error ? e.message : 'Nie udało się zsynchronizować przypomnień.' };
  }
  emit();
}

/**
 * Mounted once in the app shell: keeps the server up to date with the diary
 * totals (goal alerts) and the goals, and checks the subscription still exists.
 */
export function useReminderSync(): void {
  const { settings, loaded } = useSettings();
  const version = useDataVersion();
  const r = useReminders();
  const code = settings.aiScanCode.trim();
  const { kcal, protein } = settings.goals;

  useEffect(() => {
    ctx = { code, targets: { kcal, protein } };
  }, [code, kcal, protein]);

  // Subscription dropped by the system (iOS does this after reinstall / clearing data).
  useEffect(() => {
    if (!r.loaded || !r.pushOn) return;
    hasPushSubscription().then((ok) => {
      if (!ok) updateReminders({ pushOn: false }, false).then(() => {
        data = { ...data, syncError: 'Powiadomienia są wyłączone na tym telefonie — włącz je ponownie.' };
        emit();
      });
    });
  }, [r.loaded, r.pushOn]);

  const alerts = r.goalAlerts.some((g) => g.enabled);
  useEffect(() => {
    if (!loaded || !r.loaded || !r.pushOn) return;
    scheduleSync(alerts ? 1500 : 800);
  }, [loaded, r.loaded, r.pushOn, alerts ? version : 0, code, kcal, protein]); // eslint-disable-line react-hooks/exhaustive-deps

  // New day / back from background: refresh "today" on the server.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisible = () => document.visibilityState === 'visible' && scheduleSync(300);
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
}
