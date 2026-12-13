/**
 * PWA side of reminder notifications (Web Push).
 *
 * iPhone: works only for the app added to the Home Screen (iOS 16.4+), and the
 * permission prompt must come straight from a tap. The service worker
 * (generated in scripts/build-pwa.cjs) shows the notification; the server
 * (netlify/functions/reminders*.mts) decides when to send it.
 */
import type { ReminderState } from '../core/reminders';

export type PushAvailability = 'ok' | 'install' | 'unsupported' | 'denied';
const ENDPOINT = '/.netlify/functions/reminders';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

export function pushAvailability(): PushAvailability {
  if (typeof window === 'undefined') return 'unsupported';
  // On iOS PushManager exists only in the installed (Home Screen) app.
  if (isIos() && !standalone()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new Error('Brak połączenia z serwerem.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Błąd serwera (${res.status})`), { status: res.status });
  return data as T;
}

export async function pushServerEnabled(): Promise<boolean> {
  try {
    const r = await fetch(ENDPOINT, { cache: 'no-store' });
    return r.ok && !!(await r.json()).enabled;
  } catch {
    return false;
  }
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]);
  if (!reg) throw new Error('Aplikacja nie jest jeszcze gotowa offline (service worker). Odśwież i spróbuj ponownie.');
  return reg;
}

export async function hasPushSubscription(): Promise<boolean> {
  if (pushAvailability() !== 'ok' || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return !!(await reg?.pushManager.getSubscription());
  } catch {
    return false;
  }
}

/** Must be called directly from a tap (iOS requires it for the permission prompt). */
export async function enablePush(code: string, deviceId: string, getState: () => Promise<ReminderState>): Promise<void> {
  const avail = pushAvailability();
  if (avail === 'install') throw new Error('Najpierw dodaj Kęs do ekranu początkowego i otwórz go z ikony.');
  if (avail !== 'ok') throw new Error(avail === 'denied' ? 'Powiadomienia są zablokowane w ustawieniach telefonu.' : 'Ta przeglądarka nie obsługuje powiadomień.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Nie zezwolono na powiadomienia.');
  const { publicKey } = await call<{ publicKey: string }>({ code, action: 'key' });
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another server key cannot be reused.
  if (sub && sub.options.applicationServerKey) {
    const a = new Uint8Array(sub.options.applicationServerKey);
    const b = keyBytes(publicKey);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await call({ code, action: 'register', deviceId, subscription: sub.toJSON(), state: await getState() });
}

/** Sends the current reminder list; 'unregistered' when the server forgot this phone. */
export async function syncPush(code: string, deviceId: string, state: ReminderState): Promise<'ok' | 'unregistered'> {
  try {
    await call({ code, action: 'sync', deviceId, state });
    return 'ok';
  } catch (e) {
    if ((e as { status?: number }).status === 404) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return 'unregistered';
      await call({ code, action: 'register', deviceId, subscription: sub.toJSON(), state });
      return 'ok';
    }
    throw e;
  }
}

export async function testPush(code: string, deviceId: string): Promise<void> {
  await call({ code, action: 'test', deviceId });
}

export async function disablePush(code: string, deviceId: string): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } finally {
    await call({ code, action: 'unregister', deviceId }).catch(() => {});
  }
}
