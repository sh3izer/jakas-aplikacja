/**
 * Open Food Facts → Product mapping (pure, unit-tested).
 * Docs: https://openfoodfacts.github.io/openfoodfacts-server/api/
 */
import { BasisUnit, LABEL_PORTION, Nutrients, Serving, emptyNutrients, isFiniteNumber, KJ_PER_KCAL } from './nutrition';
import type { Product } from './types';

export interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_pl?: string;
  generic_name_pl?: string;
  brands?: string;
  quantity?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutrition_data_per?: string;
  nutriments?: Record<string, number | string | undefined>;
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
};

/** EAN-13, EAN-8, UPC-A (12) and UPC-E (8) check digit validation. */
export function isValidBarcode(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  let sum = 0;
  digits.reverse().forEach((d, i) => {
    sum += d * (i % 2 === 0 ? 3 : 1);
  });
  return (10 - (sum % 10)) % 10 === check;
}

/** Normalise scanned code: UPC-A is EAN-13 with a leading 0 in OFF. */
export function normalizeBarcode(raw: string): string {
  const code = raw.replace(/\D/g, '');
  if (code.length === 12) return '0' + code;
  return code;
}

export function detectLiquid(p: OffProduct): boolean {
  if (p.nutrition_data_per && /ml/i.test(p.nutrition_data_per)) return true;
  return !!p.quantity && /\d\s*(ml|l|cl)\b/i.test(p.quantity) && !/\d\s*(g|kg)\b/i.test(p.quantity);
}

export function mapOffProduct(p: OffProduct, now = Date.now()): Product | null {
  const code = p.code ? normalizeBarcode(p.code) : null;
  const name = (p.product_name_pl || p.product_name || p.generic_name_pl || '').trim();
  if (!name) return null;
  const n = p.nutriments ?? {};
  const nutrients: Nutrients = emptyNutrients();
  nutrients.kcal = num(n['energy-kcal_100g']);
  if (nutrients.kcal == null) {
    const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
    if (kj != null) nutrients.kcal = Math.round((kj / KJ_PER_KCAL) * 10) / 10;
  }
  nutrients.protein = num(n['proteins_100g']);
  nutrients.carbs = num(n['carbohydrates_100g']);
  nutrients.sugars = num(n['sugars_100g']);
  nutrients.fat = num(n['fat_100g']);
  nutrients.fiber = num(n['fiber_100g']);
  nutrients.salt = num(n['salt_100g']);
  if (nutrients.salt == null) {
    const sodium = num(n['sodium_100g']);
    if (sodium != null) nutrients.salt = Math.round(sodium * 2.5 * 1000) / 1000;
  }
  const unit: BasisUnit = detectLiquid(p) ? 'ml' : 'g';
  const servings: Serving[] = [];
  const pkg = p.quantity ? /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|l)\b/i.exec(p.quantity) : null;
  if (pkg) {
    const factor: Record<string, number> = { kg: 1000, g: 1, ml: 1, cl: 10, l: 1000 };
    const size = Math.round(Number(pkg[1].replace(',', '.')) * factor[pkg[2].toLowerCase()]);
    if (size > 0 && size <= 5000) servings.push({ label: `opakowanie (${p.quantity!.trim()})`, size });
  }
  // Portion printed on the label — only when its unit matches the product's
  // (a „2 kromki (50 g)” portion on a ml product made no sense).
  const sq = num(p.serving_quantity);
  const ss = p.serving_size ?? '';
  const ssUnit = /\d\s*ml\b/i.test(ss) ? 'ml' : /\d\s*g\b/i.test(ss) ? 'g' : null;
  if (sq && sq > 0 && sq <= 2000 && ssUnit === unit) servings.push({ label: LABEL_PORTION, size: Math.round(sq * 10) / 10 });
  const hasCore = [nutrients.kcal, nutrients.protein, nutrients.carbs, nutrients.fat].every(isFiniteNumber);
  return {
    id: code ? `off:${code}` : `off:${now.toString(36)}`,
    name,
    brand: p.brands ? p.brands.split(',')[0].trim() : null,
    barcode: code,
    source: 'off',
    status: hasCore ? 'community' : 'unverified',
    unit,
    refAmount: 100,
    nutrients,
    servings,
    sourceUrl: code ? `https://world.openfoodfacts.org/product/${code}` : null,
    verifiedAt: null,
    favorite: false,
    userModified: false,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
