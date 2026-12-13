/**
 * @jest-environment node
 */
import { createECDH, randomBytes } from 'node:crypto';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { type Deps, type KV, type Pusher, handleApi, runCron } from '../../netlify/lib/reminderServer';

// http_ece (web-push's own encryption dependency) decrypts like a phone would.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ece = require('http_ece') as { decrypt: (body: Buffer, o: Record<string, unknown>) => Buffer };

function memoryKV(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : null),
    set: async (k, v) => void data.set(k, structuredClone(v)),
    setIfNew: async (k, v) => (data.has(k) ? false : (data.set(k, structuredClone(v)), true)),
    del: async (k) => void data.delete(k),
    list: async (p) => [...data.keys()].filter((k) => k.startsWith(p)),
  };
}

const sub = { endpoint: 'https://web.push.apple.com/QGx-abc', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } };
const DEV = 'abcdef0123456789abcdef';
const state = { tz: 'Europe/Warsaw', reminders: [{ id: 'r1', title: 'Kreatyna', time: '20:00', repeat: { kind: 'daily' }, enabled: true }], goalAlerts: [], targets: { kcal: 2000, protein: 120 }, day: null, done: {} };

function setup(push?: Pusher, now = '2026-12-14T19:00:00Z') {
  const kv = memoryKV();
  const sent: { sub: unknown; payload: string }[] = [];
  const deps: Deps = {
    kv,
    accessCode: 'tajne',
    generateVapid: () => generateVAPIDKeys(),
    push: push ?? (async (s, payload) => (sent.push({ sub: s, payload }), 'ok')),
    now: () => new Date(now),
  };
  const call = (body: unknown) => handleApi(new Request('https://x/.netlify/functions/reminders', { method: 'POST', body: JSON.stringify(body) }), deps);
  return { kv, deps, sent, call };
}

describe('reminders API', () => {
  it('requires the access code', async () => {
    const { call, deps } = setup();
    expect((await call({ code: 'zle', action: 'key' })).status).toBe(401);
    expect((await handleApi(new Request('https://x', { method: 'GET' }), { ...deps, accessCode: undefined })).status).toBe(200);
    expect((await call({ action: 'key' })).status).toBe(401);
  });

  it('generates VAPID keys once and keeps them', async () => {
    const { call } = setup();
    const a = await (await call({ code: 'tajne', action: 'key' })).json();
    const b = await (await call({ code: 'tajne', action: 'key' })).json();
    expect(a.publicKey).toMatch(/^B[\w-]{80,}$/);
    expect(b.publicKey).toBe(a.publicKey);
  });

  it('registers, syncs, tests and unregisters a phone', async () => {
    const { call, kv, sent } = setup();
    expect((await call({ code: 'tajne', action: 'sync', deviceId: DEV, state })).status).toBe(404);
    expect((await call({ code: 'tajne', action: 'register', deviceId: DEV, subscription: { ...sub, endpoint: 'https://evil.example/x' }, state })).status).toBe(400);
    expect((await call({ code: 'tajne', action: 'register', deviceId: 'short', subscription: sub, state })).status).toBe(400);
    expect((await call({ code: 'tajne', action: 'register', deviceId: DEV, subscription: sub, state })).status).toBe(200);
    expect((await call({ code: 'tajne', action: 'sync', deviceId: DEV, state: { ...state, reminders: [] } })).status).toBe(200);
    expect((kv.data.get(`dev/${DEV}`) as { state: { reminders: unknown[] } }).state.reminders).toEqual([]);
    expect((await call({ code: 'tajne', action: 'test', deviceId: DEV })).status).toBe(200);
    expect(JSON.parse(sent[0].payload)).toMatchObject({ title: 'Kęs — test' });
    expect((await call({ code: 'tajne', action: 'unregister', deviceId: DEV })).status).toBe(200);
    expect(kv.data.has(`dev/${DEV}`)).toBe(false);
  });
});

describe('cron', () => {
  it('sends a due reminder exactly once', async () => {
    const { call, deps, sent } = setup();
    await call({ code: 'tajne', action: 'register', deviceId: DEV, subscription: sub, state });
    expect(await runCron(deps)).toEqual({ devices: 1, sent: 1, failed: 0, removed: 0 });
    expect(JSON.parse(sent[0].payload)).toEqual({ title: 'Kreatyna', body: 'Przypomnienie · 20:00', tag: 'r-r1', url: '/?tab=reminders' });
    expect((await runCron({ ...deps, now: () => new Date('2026-12-14T19:01:00Z') })).sent).toBe(0);
    expect((await runCron({ ...deps, now: () => new Date('2026-12-15T19:00:00Z') })).sent).toBe(1); // next day again
  });

  it('retries a failed delivery and forgets a gone phone', async () => {
    let result: 'failed' | 'gone' = 'failed';
    const { call, deps, kv } = setup(async () => result);
    await call({ code: 'tajne', action: 'register', deviceId: DEV, subscription: sub, state });
    expect(await runCron(deps)).toMatchObject({ sent: 0, failed: 1 });
    expect(kv.data.has(`sent/${DEV}`)).toBe(false);
    result = 'gone';
    expect(await runCron(deps)).toMatchObject({ removed: 1 });
    expect(kv.data.has(`dev/${DEV}`)).toBe(false);
  });
});

describe('web-push payload', () => {
  it('is encrypted for the phone (RFC 8291) and signed with VAPID', async () => {
    const phone = createECDH('prime256v1');
    phone.generateKeys();
    const auth = randomBytes(16);
    const vapid = generateVAPIDKeys();
    const subscription = { endpoint: 'https://web.push.apple.com/test', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } };
    const payload = JSON.stringify({ title: 'Kreatyna', body: 'Przypomnienie · 20:00' });
    const req = generateRequestDetails(subscription, payload, { vapidDetails: { subject: 'https://kes.example', ...vapid }, TTL: 3600, urgency: 'high' });
    expect(req.endpoint).toBe(subscription.endpoint);
    expect(req.headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    expect(req.headers.TTL).toBe(3600);
    const plain = ece.decrypt(req.body, { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') });
    expect(plain.toString('utf8')).toBe(payload);
  });
});
