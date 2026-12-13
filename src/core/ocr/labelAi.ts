/**
 * Nutrition label read by an AI vision model (server function
 * netlify/functions/scan-label.mts). This module holds what both sides share:
 * the JSON schema the model must answer with, and the conversion of that
 * answer into the same ParsedTable the on-device OCR produces — so the same
 * review screen, plausibility checks and confirmation rules apply.
 *
 * No imports with side effects: the server function bundles this file too.
 */
import { KJ_PER_KCAL, NUTRIENT_KEYS, NutrientKey } from '../nutrition';
import { isValidBarcode, normalizeBarcode } from '../off';
import { ParsedField, ParsedTable, finalizeTable } from './parseNutritionTable';

export const AI_VALUE_KEYS = ['kcal', 'kj', 'fat', 'carbs', 'sugars', 'fiber', 'protein', 'salt', 'sodium_mg'] as const;
export type AiValueKey = (typeof AI_VALUE_KEYS)[number];

export interface AiLabel {
  is_nutrition_label: boolean;
  basis: '100g' | '100ml' | 'portion';
  portion_size: number | null;
  package_size: number | null;
  product_name: string | null;
  barcode: string | null;
  values: Record<AiValueKey, number | null>;
  uncertain: AiValueKey[];
  note: string;
}

const nullableNumber = { anyOf: [{ type: 'number' }, { type: 'null' }] };

/** JSON schema for structured output (all properties required, no extras). */
export const AI_LABEL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_nutrition_label', 'basis', 'portion_size', 'package_size', 'product_name', 'barcode', 'values', 'uncertain', 'note'],
  properties: {
    is_nutrition_label: { type: 'boolean' },
    basis: { type: 'string', enum: ['100g', '100ml', 'portion'] },
    portion_size: nullableNumber,
    package_size: nullableNumber,
    product_name: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    barcode: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    values: {
      type: 'object',
      additionalProperties: false,
      required: [...AI_VALUE_KEYS],
      properties: Object.fromEntries(AI_VALUE_KEYS.map((k) => [k, nullableNumber])),
    },
    uncertain: { type: 'array', items: { type: 'string', enum: [...AI_VALUE_KEYS] } },
    note: { type: 'string' },
  },
} as const;

export const AI_LABEL_PROMPT = `Na zdjęciu powinna być tabela wartości odżywczych z opakowania produktu spożywczego (najczęściej po polsku).
Przepisz z niej wartości dokładnie tak, jak są wydrukowane. Zasady:
- Jeśli jest kolumna „100 g” lub „100 ml”, użyj jej (basis = "100g" lub "100ml"). Kolumnę porcji wybierz tylko, gdy nie ma kolumny na 100 g/ml (basis = "portion").
- Liczby zapisuj z kropką dziesiętną (6,5 → 6.5). Nie zaokrąglaj, nie przeliczaj i nie zgaduj.
- kcal: wartość w kcal. kj: wartość w kJ. Jeśli jest tylko jedna z nich, druga = null.
- salt: sól w gramach. Jeśli podano tylko sód, wpisz go w sodium_mg (w miligramach) i zostaw salt = null.
- sugars: „w tym cukry”. fat: tłuszcz ogółem (nie „nasycone”). carbs: węglowodany ogółem. fiber: błonnik.
- Pole, którego nie ma w tabeli albo którego nie da się odczytać, ustaw na null.
- Do „uncertain” dodaj każde pole, którego odczyt nie jest pewny (rozmazane, ucięte, odblask, możliwy brak przecinka).
- portion_size: wielkość porcji w g/ml, jeśli jest podana. package_size: masa/objętość netto całego opakowania, tylko jeśli widać ją na zdjęciu.
- product_name: nazwa produktu tylko, jeśli jest widoczna na zdjęciu, inaczej null.
- barcode: same cyfry kodu kreskowego EAN/UPC wydrukowane pod paskami, tylko jeśli kod jest na zdjęciu i wszystkie cyfry są czytelne; inaczej null. Wypełnij je także wtedy, gdy na zdjęciu jest sam kod bez tabeli.
- Jeśli na zdjęciu nie ma tabeli wartości odżywczych, ustaw is_nutrition_label = false i wszystkie wartości w „values” na null.
- note: jedno krótkie zdanie po polsku o problemach z odczytem (albo pusty tekst).`;

const KEY_MAP: Record<NutrientKey, AiValueKey> = {
  kcal: 'kcal', protein: 'protein', carbs: 'carbs', sugars: 'sugars', fat: 'fat', fiber: 'fiber', salt: 'salt',
};

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Only a full code with a correct check digit — a misread digit must not attach the product to someone else's barcode. */
export function cleanBarcode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const code = normalizeBarcode(v);
  return isValidBarcode(code) ? code : null;
}

/** Strict check of the model's answer; throws on anything unexpected. */
export function validateAiLabel(raw: unknown): AiLabel {
  const o = raw as Partial<AiLabel> | null;
  if (!o || typeof o !== 'object' || typeof o.is_nutrition_label !== 'boolean') throw new Error('Nieprawidłowa odpowiedź serwera');
  if (o.basis !== '100g' && o.basis !== '100ml' && o.basis !== 'portion') throw new Error('Nieprawidłowa odpowiedź serwera');
  const values = {} as Record<AiValueKey, number | null>;
  for (const k of AI_VALUE_KEYS) values[k] = num((o.values as Record<string, unknown> | undefined)?.[k]);
  return {
    is_nutrition_label: o.is_nutrition_label,
    basis: o.basis,
    portion_size: num(o.portion_size),
    package_size: num(o.package_size),
    product_name: typeof o.product_name === 'string' && o.product_name.trim() ? o.product_name.trim() : null,
    barcode: cleanBarcode(o.barcode),
    values,
    uncertain: Array.isArray(o.uncertain) ? o.uncertain.filter((k): k is AiValueKey => (AI_VALUE_KEYS as readonly string[]).includes(k)) : [],
    note: typeof o.note === 'string' ? o.note : '',
  };
}

/** AI answer → ParsedTable (then the shared impossible-value and plausibility checks). */
export function tableFromAi(ai: AiLabel): ParsedTable {
  const unit = ai.basis === '100ml' ? 'ml' : ai.basis === 'portion' ? 'portion' : 'g';
  const fields = {} as Record<NutrientKey, ParsedField>;
  const unsure = new Set(ai.uncertain);
  for (const k of NUTRIENT_KEYS) {
    const v = ai.values[KEY_MAP[k]];
    fields[k] = v == null
      ? { value: null, status: 'missing' }
      : unsure.has(KEY_MAP[k]) ? { value: v, status: 'review', reason: 'Niewyraźny odczyt — porównaj z opakowaniem' } : { value: v, status: 'ok' };
  }
  if (fields.kcal.value == null && ai.values.kj != null) {
    fields.kcal = { value: Math.round(ai.values.kj / KJ_PER_KCAL), status: 'review', reason: 'Przeliczono z kJ — potwierdź' };
  } else if (fields.kcal.value != null && ai.values.kj != null) {
    // Both printed: they must agree (catches a misread digit in either).
    const expected = ai.values.kj / KJ_PER_KCAL;
    if (Math.abs(expected - fields.kcal.value) > Math.max(3, expected * 0.04)) {
      fields.kcal = { ...fields.kcal, status: 'review', reason: `kcal nie zgadza się z kJ (${String(ai.values.kj).replace('.', ',')} kJ ≈ ${Math.round(expected)} kcal)` };
    }
  }
  if (fields.salt.value == null && ai.values.sodium_mg != null) {
    fields.salt = { value: Math.round((ai.values.sodium_mg / 1000) * 2.5 * 100) / 100, status: 'review', reason: 'Wyliczono z sodu (× 2,5) — potwierdź' };
  }
  return finalizeTable({
    basis: { unit, amount: unit === 'portion' ? 1 : 100, detected: true },
    servingSize: ai.portion_size && ai.portion_size > 0 ? ai.portion_size : null,
    fields,
    rows: ai.note ? [ai.note] : [],
    packageSize: ai.package_size && ai.package_size > 0 ? ai.package_size : null,
    productName: ai.product_name,
    barcode: ai.barcode,
  });
}
