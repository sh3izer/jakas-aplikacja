/**
 * Barcode → product, fastest source first:
 *   1. products on this phone (own, scanned before) — instant, offline,
 *   2. offline Open Food Facts pack (PWA) — one small file, cached,
 *   3. Open Food Facts API online.
 * Products found in 2/3 are saved locally, so the next scan is instant.
 */
import type { Product } from '../core/types';
import { getRepo } from './database';
import { lookupInPack } from './offPack';
import { fetchByBarcode } from './openFoodFacts';
import { rememberProduct } from '../state/handoff';

export type LookupSource = 'local' | 'pack' | 'online';

export async function findByBarcode(code: string, opts: { online?: boolean; onlineTimeoutMs?: number } = {}): Promise<{ product: Product | null; source: LookupSource | null }> {
  const repo = await getRepo();
  const local = await repo.getProductByBarcode(code);
  if (local) return { product: local, source: 'local' };
  const save = async (p: Product) => {
    rememberProduct(p);
    await repo.upsertProduct(p);
  };
  const packed = await lookupInPack(code);
  if (packed) {
    await save(packed);
    return { product: packed, source: 'pack' };
  }
  if (opts.online === false) return { product: null, source: null };
  const online = await fetchByBarcode(code, opts.onlineTimeoutMs);
  if (online) {
    await save(online);
    return { product: online, source: 'online' };
  }
  return { product: null, source: null };
}
