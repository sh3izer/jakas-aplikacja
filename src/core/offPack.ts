/**
 * Offline pack of Polish products from Open Food Facts (ODbL, © Open Food
 * Facts contributors — https://world.openfoodfacts.org).
 *
 * Built monthly by scripts/build-off-pack.mts from the official data export
 * and served as static files: public/off/meta.json + public/off/<NN>.json,
 * where NN = the last two digits of the barcode (100 shards, so a lookup
 * downloads one small file).
 *
 * Shared by the build script (run directly by Node) and the app, so this file
 * has no imports.
 */

/** Order of the values in a packed record. */
export const PACK_FIELDS = ['name', 'brand', 'quantity', 'per', 'kcal', 'kj', 'protein', 'carbs', 'sugars', 'fat', 'fiber', 'salt', 'sodium', 'servingQty', 'servingSize'] as const;
export type PackRecord = (string | number | null)[];

export interface PackMeta {
  version: string;
  updatedAt: string;
  count: number;
  shards: number;
  source: string;
  license: string;
}

export const PACK_SHARDS = 100;
export const shardOf = (code: string) => code.slice(-2).padStart(2, '0');

/** OFF export columns used (tab-separated CSV, header row). */
const COLS = {
  code: 'code',
  name: 'product_name',
  namePl: 'product_name_pl',
  generic: 'generic_name',
  brand: 'brands',
  quantity: 'quantity',
  countries: 'countries_tags',
  per: 'nutrition_data_per',
  kcal: 'energy-kcal_100g',
  kj: 'energy-kj_100g',
  energy: 'energy_100g',
  protein: 'proteins_100g',
  carbs: 'carbohydrates_100g',
  sugars: 'sugars_100g',
  fat: 'fat_100g',
  fiber: 'fiber_100g',
  salt: 'salt_100g',
  sodium: 'sodium_100g',
  servingQty: 'serving_quantity',
  servingSize: 'serving_size',
} as const;

export type ColumnIndex = Record<keyof typeof COLS, number>;

export function columnIndex(header: string[]): ColumnIndex {
  const idx = {} as ColumnIndex;
  for (const [k, name] of Object.entries(COLS) as [keyof typeof COLS, string][]) idx[k] = header.indexOf(name);
  if (idx.code < 0 || idx.name < 0) throw new Error('Unexpected Open Food Facts export format (no code/product_name column)');
  return idx;
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Number with sane bounds (per 100 g), rounded to keep the pack small. */
function num(s: string | undefined, max: number, decimals = 2): number | null {
  if (s == null || s.trim() === '') return null;
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/**
 * One export row → [code, record] for a product sold in Poland with a name
 * and an energy value; null for anything else.
 */
export function rowToRecord(cols: string[], idx: ColumnIndex): [string, PackRecord] | null {
  let code = clean(cols[idx.code]).replace(/\D/g, '');
  if (code.length === 12) code = '0' + code; // UPC-A → EAN-13, as the app normalises scans
  if (!/^\d{8}$|^\d{13,14}$/.test(code)) return null;
  const countries = idx.countries >= 0 ? cols[idx.countries] ?? '' : '';
  // Sold in Poland, or a Polish GS1 prefix (590).
  if (!/(^|,)en:poland(,|$)/.test(countries) && !/^0?590/.test(code)) return null;
  const name = clean((idx.namePl >= 0 && cols[idx.namePl]) || cols[idx.name] || (idx.generic >= 0 ? cols[idx.generic] : ''));
  if (!name || name.length > 120) return null;
  const at = (k: keyof typeof COLS, max: number, decimals?: number) => (idx[k] >= 0 ? num(cols[idx[k]], max, decimals) : null);
  const kcal = at('kcal', 900);
  const kj = at('kj', 3800) ?? at('energy', 3800);
  if (kcal == null && kj == null) return null;
  const per = idx.per >= 0 && /ml/i.test(cols[idx.per] ?? '') ? 'ml' : '';
  const salt = at('salt', 100, 3);
  const rec: PackRecord = [
    name,
    clean(cols[idx.brand]).split(',')[0]?.trim() || null,
    clean(idx.quantity >= 0 ? cols[idx.quantity] : '') || null,
    per,
    kcal,
    kcal == null ? kj : null,
    at('protein', 100), at('carbs', 100), at('sugars', 100), at('fat', 100), at('fiber', 100),
    salt,
    salt == null ? at('sodium', 40, 4) : null,
    at('servingQty', 2000, 1),
    clean(idx.servingSize >= 0 ? cols[idx.servingSize] : '').slice(0, 40) || null,
  ];
  while (rec.length && (rec[rec.length - 1] == null || rec[rec.length - 1] === '')) rec.pop(); // smaller files
  return [code, rec];
}

/** Packed record → the shape of an Open Food Facts API product (for mapOffProduct). */
export function recordToOff(code: string, r: PackRecord) {
  const v = (i: number) => (typeof r[i] === 'number' ? (r[i] as number) : undefined);
  return {
    code,
    product_name: String(r[0] ?? ''),
    brands: (r[1] as string | null) ?? undefined,
    quantity: (r[2] as string | null) ?? undefined,
    nutrition_data_per: r[3] === 'ml' ? '100ml' : undefined,
    serving_quantity: v(13),
    serving_size: typeof r[14] === 'string' ? r[14] : undefined,
    nutriments: {
      'energy-kcal_100g': v(4) as number | undefined,
      'energy-kj_100g': v(5) as number | undefined,
      proteins_100g: v(6) as number | undefined,
      carbohydrates_100g: v(7) as number | undefined,
      sugars_100g: v(8) as number | undefined,
      fat_100g: v(9) as number | undefined,
      fiber_100g: v(10) as number | undefined,
      salt_100g: v(11) as number | undefined,
      sodium_100g: v(12) as number | undefined,
    },
  };
}
