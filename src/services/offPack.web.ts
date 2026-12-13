/**
 * Offline Open Food Facts pack (PWA). Files: <base>/off/meta.json and
 * <base>/off/NN.json (NN = last two digits of the barcode). A lookup downloads
 * one small shard and keeps it in the Cache API, so the next lookup in that
 * shard — and every lookup after "Pobierz na telefon" — works offline and
 * instantly. Caches of older pack versions are deleted.
 */
import { PACK_SHARDS, type PackMeta, type PackRecord, recordToOff, shardOf } from '../core/offPack';
import { mapOffProduct } from '../core/off';
import type { Product } from '../core/types';
import { BASE_PATH } from './webBase';

export const offPackSupported = typeof caches !== 'undefined';

const DIR = `${BASE_PATH}/off`;
const CACHE_PREFIX = 'kes-off-';
const META_KEY = 'kes.offPackMeta';

let metaPromise: Promise<PackMeta | null> | null = null;
const shardMemo = new Map<string, Record<string, PackRecord>>();

function storedMeta(): PackMeta | null {
  try {
    const s = localStorage.getItem(META_KEY);
    return s ? (JSON.parse(s) as PackMeta) : null;
  } catch {
    return null;
  }
}

async function fetchMeta(): Promise<PackMeta | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${DIR}/meta.json`, { cache: 'no-cache', signal: ctrl.signal });
    if (!res.ok) return storedMeta();
    const meta = (await res.json()) as PackMeta;
    if (!meta?.version) return storedMeta();
    localStorage.setItem(META_KEY, JSON.stringify(meta));
    dropOldCaches(meta.version);
    return meta;
  } catch {
    return storedMeta(); // offline: use the version downloaded before
  } finally {
    clearTimeout(t);
  }
}

function getMeta(): Promise<PackMeta | null> {
  if (!metaPromise) metaPromise = fetchMeta();
  return metaPromise;
}

function dropOldCaches(version: string) {
  if (!offPackSupported) return;
  caches.keys().then((keys) => keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_PREFIX + version).forEach((k) => caches.delete(k))).catch(() => {});
}

const shardUrl = (meta: PackMeta, shard: string) => `${DIR}/${shard}.json?v=${meta.version}`;

async function loadShard(meta: PackMeta, shard: string): Promise<Record<string, PackRecord> | null> {
  const key = meta.version + shard;
  const memo = shardMemo.get(key);
  if (memo) return memo;
  const url = shardUrl(meta, shard);
  let res: Response | undefined;
  const cache = offPackSupported ? await caches.open(CACHE_PREFIX + meta.version) : null;
  res = await cache?.match(url);
  if (!res) {
    try {
      res = await fetch(url);
    } catch {
      return null; // offline and not downloaded yet
    }
    if (!res.ok) return null;
    await cache?.put(url, res.clone());
  }
  const data = (await res.json()) as Record<string, PackRecord>;
  shardMemo.set(key, data);
  return data;
}

/** Product from the pack, or null (not in the pack / pack unavailable). */
export async function lookupInPack(code: string): Promise<Product | null> {
  try {
    const meta = await getMeta();
    if (!meta) return null;
    const rec = (await loadShard(meta, shardOf(code)))?.[code];
    return rec ? mapOffProduct(recordToOff(code, rec)) : null;
  } catch {
    return null;
  }
}

export async function packInfo(): Promise<{ meta: PackMeta | null; cached: number }> {
  const meta = await getMeta();
  if (!meta || !offPackSupported) return { meta, cached: 0 };
  const keys = await (await caches.open(CACHE_PREFIX + meta.version)).keys();
  return { meta, cached: keys.length };
}

/** Downloads every shard for offline use. */
export async function downloadPack(onProgress?: (done: number, total: number) => void): Promise<void> {
  metaPromise = null; // fetch the newest version first
  const meta = await getMeta();
  if (!meta) throw new Error('Baza offline nie jest dostępna na serwerze — sprawdź internet.');
  const cache = await caches.open(CACHE_PREFIX + meta.version);
  let done = 0;
  const shards = Array.from({ length: PACK_SHARDS }, (_, i) => String(i).padStart(2, '0'));
  // A few at a time: fast, but gentle on a phone connection.
  for (let i = 0; i < shards.length; i += 6) {
    await Promise.all(shards.slice(i, i + 6).map(async (s) => {
      const url = shardUrl(meta, s);
      if (!(await cache.match(url))) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Nie udało się pobrać części ${s} (HTTP ${res.status})`);
        await cache.put(url, res);
      }
      onProgress?.(++done, shards.length);
    }));
  }
}
