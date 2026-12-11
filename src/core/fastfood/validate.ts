/**
 * Schema + validator for the Polish fast food catalogue (data/fastfood/pl.json).
 *
 * This file intentionally has NO imports so it can be executed directly by
 * Node (scripts/fastfood.mjs) as well as bundled into the app.
 *
 * Data policy (enforced here):
 *  - status "verified": values copied from an OFFICIAL source of the chain
 *    (website / PDF / in-store table). `source_url` and `verified_at` required,
 *    all of kcal/protein/carbs/fat must be present.
 *  - status "unverified": the product exists but values were not confirmed
 *    from an official source. Nutrition MAY be null. The app shows a clear
 *    "niezweryfikowane" badge and never presents such values as official.
 *  - No value may be guessed. Unknown = null.
 */

export type FastFoodStatus = 'verified' | 'unverified';

export interface FastFoodNutrition {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  sugars: number | null;
  fat: number | null;
  fiber: number | null;
  salt: number | null;
}

export interface FastFoodItem {
  id: string;
  chain: string;
  name: string;
  aliases?: string[];
  category?: string;
  /** Weight of one portion in grams, if published. */
  portion_g: number | null;
  /** Values per ONE portion as published by the chain (most chains publish per portion). */
  per_portion: FastFoodNutrition | null;
  /** Values per 100 g, if published. */
  per_100g: FastFoodNutrition | null;
  status: FastFoodStatus;
  source: string | null;
  source_url: string | null;
  /** ISO date (YYYY-MM-DD) of the last check against the source. */
  verified_at: string | null;
  seasonal?: boolean;
  available_from?: string | null;
  available_to?: string | null;
  notes?: string;
}

export interface FastFoodCatalog {
  schema: 1;
  version: number;
  updated_at: string;
  market: 'PL';
  items: FastFoodItem[];
}

export interface CatalogError {
  path: string;
  message: string;
}

const KEYS = ['kcal', 'protein', 'carbs', 'sugars', 'fat', 'fiber', 'salt'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkNutrition(n: unknown, path: string, errors: CatalogError[]): n is FastFoodNutrition {
  if (n === null) return false;
  if (typeof n !== 'object') {
    errors.push({ path, message: 'must be an object or null' });
    return false;
  }
  const obj = n as Record<string, unknown>;
  for (const k of KEYS) {
    const v = obj[k];
    if (v === undefined) errors.push({ path: `${path}.${k}`, message: 'missing key (use null for unknown)' });
    else if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) errors.push({ path: `${path}.${k}`, message: 'must be a number >= 0 or null' });
  }
  const sug = obj.sugars as number | null;
  const carbs = obj.carbs as number | null;
  if (typeof sug === 'number' && typeof carbs === 'number' && sug > carbs + 0.05) errors.push({ path, message: 'sugars > carbs' });
  return true;
}

function hasCore(n: FastFoodNutrition | null): boolean {
  return !!n && [n.kcal, n.protein, n.carbs, n.fat].every((v) => typeof v === 'number');
}

export function validateCatalog(data: unknown): CatalogError[] {
  const errors: CatalogError[] = [];
  if (!data || typeof data !== 'object') return [{ path: '$', message: 'catalog must be an object' }];
  const c = data as Record<string, unknown>;
  if (c.schema !== 1) errors.push({ path: '$.schema', message: 'unsupported schema (expected 1)' });
  if (typeof c.version !== 'number' || !Number.isInteger(c.version) || c.version < 1) errors.push({ path: '$.version', message: 'must be a positive integer' });
  if (typeof c.updated_at !== 'string' || !DATE_RE.test(c.updated_at)) errors.push({ path: '$.updated_at', message: 'must be YYYY-MM-DD' });
  if (c.market !== 'PL') errors.push({ path: '$.market', message: 'must be "PL"' });
  if (!Array.isArray(c.items)) return [...errors, { path: '$.items', message: 'must be an array' }];

  const ids = new Set<string>();
  c.items.forEach((raw, i) => {
    const p = `$.items[${i}]`;
    if (!raw || typeof raw !== 'object') {
      errors.push({ path: p, message: 'must be an object' });
      return;
    }
    const it = raw as Record<string, unknown>;
    if (typeof it.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(it.id)) errors.push({ path: `${p}.id`, message: 'lowercase slug required' });
    else if (ids.has(it.id)) errors.push({ path: `${p}.id`, message: `duplicate id ${it.id}` });
    else ids.add(it.id);
    if (typeof it.chain !== 'string' || !it.chain.trim()) errors.push({ path: `${p}.chain`, message: 'required' });
    if (typeof it.name !== 'string' || !it.name.trim()) errors.push({ path: `${p}.name`, message: 'required' });
    if (it.portion_g !== null && (typeof it.portion_g !== 'number' || it.portion_g <= 0)) errors.push({ path: `${p}.portion_g`, message: 'number > 0 or null' });
    const hasPortion = checkNutrition(it.per_portion ?? null, `${p}.per_portion`, errors);
    const has100 = checkNutrition(it.per_100g ?? null, `${p}.per_100g`, errors);
    if (it.status !== 'verified' && it.status !== 'unverified') errors.push({ path: `${p}.status`, message: 'verified | unverified' });
    if (it.verified_at !== null && (typeof it.verified_at !== 'string' || !DATE_RE.test(it.verified_at))) errors.push({ path: `${p}.verified_at`, message: 'YYYY-MM-DD or null' });
    if (it.status === 'verified') {
      if (typeof it.source_url !== 'string' || !/^https:\/\//.test(it.source_url)) errors.push({ path: `${p}.source_url`, message: 'verified items need an https source_url' });
      if (typeof it.verified_at !== 'string') errors.push({ path: `${p}.verified_at`, message: 'verified items need verified_at' });
      if (!hasCore((hasPortion ? it.per_portion : null) as FastFoodNutrition | null) && !hasCore((has100 ? it.per_100g : null) as FastFoodNutrition | null)) {
        errors.push({ path: p, message: 'verified items need kcal, protein, carbs and fat' });
      }
      if (hasPortion && !has100 && it.portion_g == null) {
        // Allowed: portion-only data is common. App logs it as portion-based product.
      }
    }
    for (const k of ['available_from', 'available_to'] as const) {
      const v = it[k];
      if (v != null && (typeof v !== 'string' || !DATE_RE.test(v))) errors.push({ path: `${p}.${k}`, message: 'YYYY-MM-DD or null' });
    }
  });
  return errors;
}

/** Items whose verification is older than `maxAgeDays` (or never verified). */
export function staleItems(catalog: FastFoodCatalog, today: string, maxAgeDays = 90): FastFoodItem[] {
  const t = Date.parse(today);
  return catalog.items.filter((it) => {
    if (!it.verified_at) return true;
    return (t - Date.parse(it.verified_at)) / 86_400_000 > maxAgeDays;
  });
}

/** Whether a (seasonal) item is on offer on a given day. Unknown windows = available. */
export function isAvailable(it: FastFoodItem, day: string): boolean {
  if (it.available_from && day < it.available_from) return false;
  if (it.available_to && day > it.available_to) return false;
  return true;
}
