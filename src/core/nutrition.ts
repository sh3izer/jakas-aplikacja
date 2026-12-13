/**
 * Core nutrition math.
 *
 * Golden rule of this module: a product always stores *reference* values
 * ("per `amount` of `unit`", e.g. per 100 g, per 100 ml or per 1 portion).
 * Everything the user sees for an eaten quantity is DERIVED on the fly with
 * `scaleNutrients(reference, quantity)`. Derived values are never persisted,
 * which makes double conversion (scaling an already scaled value) impossible.
 */

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'sugars', 'fat', 'fiber', 'salt'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** `null` means "unknown" — never silently treated as 0 in product data. */
export type Nutrients = Record<NutrientKey, number | null>;

export type BasisUnit = 'g' | 'ml' | 'portion';

export interface Reference {
  unit: BasisUnit;
  /** Amount the nutrient values refer to: 100 for g/ml, 1 for portion. */
  amount: number;
  nutrients: Nutrients;
}

/** Serving label used for "the whole package" (net weight from the label). */
export const PACKAGE_LABEL = 'całe opakowanie';
/** Portion size printed on the label (Open Food Facts / table photo). */
export const LABEL_PORTION = 'porcja z etykiety';
export const isPackageServing = (label: string) => label === PACKAGE_LABEL || label.startsWith('opakowanie');
/** Chip text: „całe opakowanie (500 g)”, „porcja z etykiety (30 g)”. */
export function servingText(s: { label: string; size: number }, unit: string): string {
  if (isPackageServing(s.label)) return `${PACKAGE_LABEL} (${formatNumber(s.size, 1)} ${unit})`;
  return s.label.includes('(') ? s.label : `${s.label} (${formatNumber(s.size, 1)} ${unit})`;
}

/** Portions cached from Open Food Facts by older versions („porcja (2 kromki)”) — no longer shown. */
export const isOffServing = (label: string) => label.startsWith('porcja (');

export interface Serving {
  label: string;
  /** Size of one serving expressed in the product's basis unit (g or ml). */
  size: number;
}

export const NUTRIENT_LABELS: Record<NutrientKey, string> = {
  kcal: 'Kalorie',
  protein: 'Białko',
  carbs: 'Węglowodany',
  sugars: 'w tym cukry',
  fat: 'Tłuszcze',
  fiber: 'Błonnik',
  salt: 'Sól',
};

export const NUTRIENT_UNITS: Record<NutrientKey, string> = {
  kcal: 'kcal',
  protein: 'g',
  carbs: 'g',
  sugars: 'g',
  fat: 'g',
  fiber: 'g',
  salt: 'g',
};

export function emptyNutrients(): Nutrients {
  return { kcal: null, protein: null, carbs: null, sugars: null, fat: null, fiber: null, salt: null };
}

export function zeroNutrients(): Record<NutrientKey, number> {
  return { kcal: 0, protein: 0, carbs: 0, sugars: 0, fat: 0, fiber: 0, salt: 0 };
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Default reference amount for a unit (100 g / 100 ml / 1 portion). */
export function defaultReferenceAmount(unit: BasisUnit): number {
  return unit === 'portion' ? 1 : 100;
}

/**
 * Scale reference values to an eaten quantity (expressed in the same unit as
 * the reference). Unknown values stay unknown. Throws on invalid input so a
 * programming error can never produce a silently wrong number.
 */
export function scaleNutrients(ref: Reference, quantity: number): Nutrients {
  if (!isFiniteNumber(ref.amount) || ref.amount <= 0) {
    throw new Error(`Invalid reference amount: ${ref.amount}`);
  }
  if (!isFiniteNumber(quantity) || quantity < 0) {
    throw new Error(`Invalid quantity: ${quantity}`);
  }
  const factor = quantity / ref.amount;
  const out = emptyNutrients();
  for (const key of NUTRIENT_KEYS) {
    const v = ref.nutrients[key];
    out[key] = isFiniteNumber(v) ? v * factor : null;
  }
  return out;
}

export interface Totals {
  values: Record<NutrientKey, number>;
  /** Number of summed items that had this nutrient unknown. */
  missing: Record<NutrientKey, number>;
}

/** Sum unrounded values; rounding happens only for display. */
export function sumNutrients(list: Nutrients[]): Totals {
  const values = zeroNutrients();
  const missing = zeroNutrients();
  for (const n of list) {
    for (const key of NUTRIENT_KEYS) {
      const v = n[key];
      if (isFiniteNumber(v)) values[key] += v;
      else missing[key] += 1;
    }
  }
  return { values, missing };
}

/** Round half away from zero with a binary-float correction (1.005 -> 1.01). */
export function roundTo(value: number, decimals: number): number {
  const p = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(value) * p + 1e-9)) / p;
}

/** Display precision per nutrient. */
export function roundNutrient(key: NutrientKey, value: number): number {
  if (key === 'kcal') return roundTo(value, 0);
  if (key === 'salt') return roundTo(value, 2);
  return roundTo(value, 1);
}

/** Polish number formatting: decimal comma, no trailing zeros. */
export function formatNumber(value: number, decimals = 1): string {
  const r = roundTo(value, decimals);
  const s = Number.isInteger(r) ? String(r) : r.toFixed(decimals).replace(/0+$/, '').replace(/\.$/, '');
  return s.replace('.', ',');
}

export function formatNutrient(key: NutrientKey, value: number | null, withUnit = true): string {
  if (!isFiniteNumber(value)) return '—';
  const decimals = key === 'kcal' ? 0 : key === 'salt' ? 2 : 1;
  const num = formatNumber(value, decimals);
  return withUnit ? `${num} ${NUTRIENT_UNITS[key]}` : num;
}

/**
 * Parse user / OCR input in Polish or international format.
 * Accepts "12,5", "12.5", "1 046", "1.046,5", "1,046.5", " 7 ". Returns null
 * for anything that is not a clean non-negative number.
 */
export function parseDecimal(input: string | null | undefined): number | null {
  if (input == null) return null;
  let s = String(input).trim().replace(/[  \s]/g, '');
  if (s === '') return null;
  if (!/^\d[\d.,]*$/.test(s) && !/^[.,]\d+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Both present: the later one is the decimal separator.
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    s = s.split(thousandSep).join('');
    s = s.replace(decimalSep, '.');
  } else if (lastComma >= 0) {
    if ((s.match(/,/g) || []).length > 1) return null;
    s = s.replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1) {
    return null;
  }
  if (s.startsWith('.')) s = '0' + s;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Atwater estimate. Fiber counted at 2 kcal/g (EU regulation 1169/2011). */
export function estimateKcal(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat' | 'fiber'>): number | null {
  if (![n.protein, n.carbs, n.fat].every(isFiniteNumber)) return null;
  return 4 * (n.protein as number) + 4 * (n.carbs as number) + 9 * (n.fat as number) + 2 * (isFiniteNumber(n.fiber) ? n.fiber : 0);
}

export const KJ_PER_KCAL = 4.184;

export interface ValidationIssue {
  field: NutrientKey | 'general';
  message: string;
}

/**
 * Plausibility checks for reference values. Returns problems the user should
 * look at; an empty array means the data is consistent.
 */
export function validateReference(ref: Reference): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const n = ref.nutrients;
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    if (v != null && (!Number.isFinite(v) || v < 0)) issues.push({ field: key, message: 'Wartość musi być liczbą ≥ 0' });
  }
  if (!isFiniteNumber(ref.amount) || ref.amount <= 0) issues.push({ field: 'general', message: 'Nieprawidłowa ilość referencyjna' });
  if (n.kcal == null) issues.push({ field: 'kcal', message: 'Brak wartości energetycznej' });
  if (ref.unit !== 'portion' && isFiniteNumber(ref.amount) && ref.amount > 0) {
    const per100 = (v: number | null) => (isFiniteNumber(v) ? (v * 100) / ref.amount : 0);
    const mass = per100(n.protein) + per100(n.carbs) + per100(n.fat) + per100(n.fiber) + per100(n.salt);
    if (ref.unit === 'g' && mass > 100.5) issues.push({ field: 'general', message: 'Suma składników przekracza 100 g na 100 g' });
    if (isFiniteNumber(n.kcal) && per100(n.kcal) > 900) issues.push({ field: 'kcal', message: 'Ponad 900 kcal na 100 g/ml — sprawdź (kJ zamiast kcal?)' });
  }
  if (isFiniteNumber(n.sugars) && isFiniteNumber(n.carbs) && n.sugars > n.carbs + 0.05) {
    issues.push({ field: 'sugars', message: 'Cukry nie mogą przekraczać węglowodanów' });
  }
  const est = estimateKcal(n);
  if (est != null && isFiniteNumber(n.kcal) && Math.max(est, n.kcal) > 20) {
    const diff = Math.abs(est - n.kcal) / Math.max(est, n.kcal);
    if (diff > 0.25) issues.push({ field: 'kcal', message: `Kalorie nie zgadzają się z makroskładnikami (ok. ${Math.round(est)} kcal wg makro)` });
  }
  return issues;
}

/** Convert a quantity chosen as N servings to the basis unit. */
export function servingsToQuantity(serving: Serving, count: number): number {
  if (!isFiniteNumber(serving.size) || serving.size <= 0) throw new Error('Invalid serving size');
  if (!isFiniteNumber(count) || count < 0) throw new Error('Invalid serving count');
  return serving.size * count;
}

export function unitLabel(unit: BasisUnit): string {
  return unit === 'portion' ? 'porcja' : unit;
}

export function quantityLabel(unit: BasisUnit, quantity: number): string {
  if (unit === 'portion') {
    const q = formatNumber(quantity, 2);
    return quantity === 1 ? '1 porcja' : `${q} porcji`;
  }
  return `${formatNumber(quantity, 1)} ${unit}`;
}
