/**
 * Remote updates of the fast food catalogue.
 *
 * The catalogue is a JSON file (data/fastfood/pl.json) maintained by an
 * administrator. Set `expo.extra.fastFoodCatalogUrl` in app.json to a public
 * URL of that file (e.g. a GitHub raw URL or Supabase Storage). The app checks
 * it at most once a day, validates it with the same validator as CI and only
 * then applies it. Without a URL the bundled catalogue is used.
 */
import Constants from 'expo-constants';
import { validateCatalog, type FastFoodCatalog } from '../core/fastfood/validate';
import { getRepo } from './database';

export function catalogUrl(): string | null {
  const url = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)?.fastFoodCatalogUrl;
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null;
}

export type UpdateResult =
  | { status: 'disabled' }
  | { status: 'skipped' }
  | { status: 'up-to-date'; version: number }
  | { status: 'updated'; version: number; inserted: number; updated: number; kept: number }
  | { status: 'error'; message: string };

const DAY = 24 * 60 * 60 * 1000;

export async function checkFastFoodUpdates(force = false): Promise<UpdateResult> {
  const url = catalogUrl();
  if (!url) return { status: 'disabled' };
  const repo = await getRepo();
  const lastCheck = (await repo.getSetting<number>('fastfood.lastCheck')) ?? 0;
  if (!force && Date.now() - lastCheck < DAY) return { status: 'skipped' };
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { status: 'error', message: `HTTP ${res.status}` };
    const data = await res.json();
    const errors = validateCatalog(data);
    if (errors.length) return { status: 'error', message: `Katalog odrzucony: ${errors[0].path} ${errors[0].message}` };
    const catalog = data as FastFoodCatalog;
    await repo.setSetting('fastfood.lastCheck', Date.now());
    const current = (await repo.getSetting<number>('fastfood.version')) ?? 0;
    if (catalog.version <= current) return { status: 'up-to-date', version: current };
    const r = await repo.syncFastFood(catalog);
    return { status: 'updated', version: catalog.version, ...r };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : 'Nieznany błąd' };
  }
}
