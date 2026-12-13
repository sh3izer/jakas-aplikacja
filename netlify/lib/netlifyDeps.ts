/**
 * Production wiring for netlify/lib/reminderServer.ts: Netlify Blobs as the
 * store and the `web-push` library for delivery (VAPID, RFC 8291 encryption).
 */
import { getStore } from '@netlify/blobs';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import type { Deps, KV, PushResult, Subscription, Vapid } from './reminderServer';

function blobsKV(): KV {
  // strong: a reminder edited a moment ago must be seen by the next run.
  // Created on first use, so GET /reminders (status) works without Blobs.
  let s: ReturnType<typeof getStore> | null = null;
  const store = new Proxy({} as ReturnType<typeof getStore>, {
    get: (_t, prop) => {
      s ??= getStore({ name: 'kes-reminders', consistency: 'strong' });
      const v = Reflect.get(s, prop);
      return typeof v === 'function' ? v.bind(s) : v;
    },
  });
  return {
    get: (k) => store.get(k, { type: 'json' }),
    set: async (k, v) => {
      await store.setJSON(k, v);
    },
    setIfNew: async (k, v) => (await store.setJSON(k, v, { onlyIfNew: true })).modified,
    del: (k) => store.delete(k),
    list: async (prefix) => (await store.list({ prefix })).blobs.map((b) => b.key),
  };
}

async function push(sub: Subscription, payload: string, vapid: Vapid): Promise<PushResult> {
  try {
    await sendNotification(sub, payload, {
      vapidDetails: { subject: process.env.URL || 'https://jakas-aplikacja.netlify.app', publicKey: vapid.publicKey, privateKey: vapid.privateKey },
      TTL: 3600, // a reminder delivered hours late is useless
      urgency: 'high',
      timeout: 10_000,
    });
    return 'ok';
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    console.warn('push failed', status, e instanceof Error ? e.message : e);
    return 'failed';
  }
}

export function netlifyDeps(): Deps {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  return {
    kv: blobsKV(),
    push,
    accessCode: process.env.KES_ACCESS_CODE,
    generateVapid: () => generateVAPIDKeys(),
    envVapid: pub && priv ? { publicKey: pub, privateKey: priv } : null,
  };
}
