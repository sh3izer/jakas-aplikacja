/**
 * Offline Open Food Facts pack — served with the PWA (see offPack.web.ts).
 * The native build has no bundled pack: lookups fall back to the online API.
 */
import type { PackMeta } from '../core/offPack';
import type { Product } from '../core/types';

export const offPackSupported = false;
export async function lookupInPack(_code: string): Promise<Product | null> {
  return null;
}
export async function packInfo(): Promise<{ meta: PackMeta | null; cached: number }> {
  return { meta: null, cached: 0 };
}
export async function downloadPack(_onProgress?: (done: number, total: number) => void): Promise<void> {
  throw new Error('Niedostępne w tej wersji');
}
