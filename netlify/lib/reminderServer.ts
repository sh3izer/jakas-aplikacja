/**
 * Server side of reminders: an HTTP API the app syncs to, and a job that runs
 * every minute and sends due notifications as Web Push.
 *
 * Storage and push delivery are injected, so this file is tested in Jest with
 * an in-memory store (src/__tests__/reminderServer.test.ts); the Netlify
 * functions wire in Netlify Blobs and the `web-push` library.
 *
 * Stored per phone (key `dev/<deviceId>`): its push subscription and the
 * reminder list + today's kcal/protein totals the app sent. Nothing else —
 * no diary, no products. `sent/<deviceId>` remembers what was delivered.
 */
import { timingSafeEqual } from 'node:crypto';
import { type PushMessage, type ReminderState, cleanState, dueMessages } from '../../src/core/reminders';

export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  /** Writes only if the key does not exist yet; false if it did. */
  setIfNew(key: string, value: unknown): Promise<boolean>;
  del(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Vapid {
  publicKey: string;
  privateKey: string;
}

/** 'gone' = the phone unsubscribed (HTTP 404/410): forget it. */
export type PushResult = 'ok' | 'gone' | 'failed';
export type Pusher = (sub: Subscription, payload: string, vapid: Vapid) => Promise<PushResult>;

export interface Deps {
  kv: KV;
  push: Pusher;
  accessCode: string | undefined;
  generateVapid: () => Vapid;
  /** VAPID keys from env vars, if set (otherwise generated once and stored). */
  envVapid?: Vapid | null;
  now?: () => Date;
  /** Push services we deliver to (prevents using the server to call other URLs). */
  allowEndpoint?: (url: URL) => boolean;
}

interface DeviceRecord {
  subscription: Subscription;
  state: ReminderState;
  updatedAt: string;
}

const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
export const defaultAllowEndpoint = (u: URL) => u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;

function cleanSubscription(v: unknown, allow: (u: URL) => boolean): Subscription | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof o.endpoint !== 'string' || o.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(o.endpoint);
  } catch {
    return null;
  }
  if (!allow(url)) return null;
  const p256dh = o.keys?.p256dh;
  const auth = o.keys?.auth;
  const b64 = /^[A-Za-z0-9_\-+/=]{8,200}$/;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !b64.test(p256dh) || !b64.test(auth)) return null;
  return { endpoint: o.endpoint, keys: { p256dh, auth } };
}

export async function getVapid(deps: Deps): Promise<Vapid> {
  if (deps.envVapid) return deps.envVapid;
  const stored = (await deps.kv.get('vapid')) as Vapid | null;
  if (stored?.publicKey && stored.privateKey) return stored;
  const fresh = deps.generateVapid();
  if (await deps.kv.setIfNew('vapid', fresh)) return fresh;
  return (await deps.kv.get('vapid')) as Vapid; // another request was first
}

/**
 *   GET  → { enabled }
 *   POST { code, action: 'key' }                                   → { publicKey }
 *   POST { code, action: 'register', deviceId, subscription, state } → { ok }
 *   POST { code, action: 'sync', deviceId, state }                 → { ok } | 404 (register again)
 *   POST { code, action: 'test', deviceId }                        → { ok }
 *   POST { code, action: 'unregister', deviceId }                  → { ok }
 */
export async function handleApi(req: Request, deps: Deps): Promise<Response> {
  const enabled = !!deps.accessCode;
  if (req.method === 'GET') return json(200, { enabled });
  if (req.method !== 'POST') return json(405, { error: 'Metoda niedozwolona' });
  if (!enabled) return json(503, { error: 'Powiadomienia nie są skonfigurowane na serwerze (brak KES_ACCESS_CODE).' });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Nieprawidłowe żądanie' });
  }
  if (typeof body.code !== 'string' || !sameSecret(body.code, deps.accessCode!)) return json(401, { error: 'Nieprawidłowy kod dostępu' });

  if (body.action === 'key') return json(200, { publicKey: (await getVapid(deps)).publicKey });

  const deviceId = typeof body.deviceId === 'string' && DEVICE_ID.test(body.deviceId) ? body.deviceId : null;
  if (!deviceId) return json(400, { error: 'Brak identyfikatora telefonu' });
  const key = `dev/${deviceId}`;
  const now = (deps.now ?? (() => new Date()))();

  switch (body.action) {
    case 'register': {
      const subscription = cleanSubscription(body.subscription, deps.allowEndpoint ?? defaultAllowEndpoint);
      const state = cleanState(body.state);
      if (!subscription) return json(400, { error: 'Nieprawidłowa subskrypcja powiadomień' });
      if (!state) return json(400, { error: 'Nieprawidłowe dane przypomnień' });
      await deps.kv.set(key, { subscription, state, updatedAt: now.toISOString() } satisfies DeviceRecord);
      return json(200, { ok: true });
    }
    case 'sync': {
      const rec = (await deps.kv.get(key)) as DeviceRecord | null;
      if (!rec) return json(404, { error: 'Telefon nie jest zarejestrowany' });
      const state = cleanState(body.state);
      if (!state) return json(400, { error: 'Nieprawidłowe dane przypomnień' });
      await deps.kv.set(key, { ...rec, state, updatedAt: now.toISOString() } satisfies DeviceRecord);
      return json(200, { ok: true });
    }
    case 'test': {
      const rec = (await deps.kv.get(key)) as DeviceRecord | null;
      if (!rec) return json(404, { error: 'Telefon nie jest zarejestrowany' });
      const payload = JSON.stringify({ title: 'Kęs — test', body: 'Powiadomienia działają.', tag: 'test', url: '/?tab=reminders' });
      const r = await deps.push(rec.subscription, payload, await getVapid(deps));
      if (r === 'gone') {
        await deps.kv.del(key);
        return json(410, { error: 'Subskrypcja wygasła — włącz powiadomienia ponownie.' });
      }
      return r === 'ok' ? json(200, { ok: true }) : json(502, { error: 'Serwer powiadomień nie przyjął wiadomości. Spróbuj ponownie.' });
    }
    case 'unregister':
      await deps.kv.del(key);
      await deps.kv.del(`sent/${deviceId}`);
      return json(200, { ok: true });
    default:
      return json(400, { error: 'Nieznana operacja' });
  }
}

/** Keys of messages sent in the last few days, per phone. */
type SentLog = Record<string, string>;

export interface CronReport {
  devices: number;
  sent: number;
  failed: number;
  removed: number;
}

export async function runCron(deps: Deps): Promise<CronReport> {
  const now = (deps.now ?? (() => new Date()))();
  const report: CronReport = { devices: 0, sent: 0, failed: 0, removed: 0 };
  const keys = await deps.kv.list('dev/');
  if (!keys.length) return report;
  const vapid = await getVapid(deps);
  const cutoff = new Date(now.getTime() - 3 * 86_400_000).toISOString();

  for (const key of keys) {
    const rec = (await deps.kv.get(key)) as DeviceRecord | null;
    if (!rec?.subscription || !rec.state) continue;
    report.devices++;
    const deviceId = key.slice(4);
    const log: SentLog = ((await deps.kv.get(`sent/${deviceId}`)) as SentLog | null) ?? {};
    const messages: PushMessage[] = dueMessages(rec.state, now, new Set(Object.keys(log)));
    if (!messages.length) continue;
    let changed = false;
    let gone = false;
    for (const m of messages) {
      const r = await deps.push(rec.subscription, JSON.stringify({ title: m.title, body: m.body, tag: m.tag, url: m.url }), vapid);
      if (r === 'gone') {
        gone = true;
        break;
      }
      if (r === 'ok') {
        log[m.key] = now.toISOString();
        report.sent++;
        changed = true;
      } else report.failed++; // retried next minute, within the catch-up window
    }
    if (gone) {
      await deps.kv.del(key);
      await deps.kv.del(`sent/${deviceId}`);
      report.removed++;
      continue;
    }
    if (changed) {
      for (const [k, at] of Object.entries(log)) if (at < cutoff) delete log[k];
      await deps.kv.set(`sent/${deviceId}`, log);
    }
  }
  return report;
}
