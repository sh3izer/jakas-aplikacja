/**
 * Parser turning OCR output of a nutrition facts table into structured,
 * *reviewable* values.
 *
 * Design principles:
 *  - Never pretend certainty. Every field carries a status:
 *      'ok'      – read cleanly and consistent with the rest of the table,
 *      'review'  – a value was found but something is doubtful (the UI forces
 *                  the user to confirm it before saving),
 *      'missing' – nothing usable was found.
 *  - Handles Polish/EU number formats (decimal comma), "<0,5 g", mg units,
 *    kJ + kcal on one or two rows, sodium instead of salt, tables with both
 *    "100 g" and "porcja" columns, and multilingual labels (PL/EN/DE/FR/IT/CS).
 *  - Works with or without bounding boxes. With boxes, fragments printed on
 *    the same visual row are merged first (Vision often splits label and
 *    value into separate observations).
 */

import { BasisUnit, KJ_PER_KCAL, NUTRIENT_KEYS, NutrientKey, Nutrients, emptyNutrients, parseDecimal, validateReference } from '../nutrition';

export interface OcrLine {
  text: string;
  /** 0..1, if the engine provides it. */
  confidence?: number;
  /** Normalised bounding box, origin top-left, 0..1. Optional. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export type FieldStatus = 'ok' | 'review' | 'missing';

export interface ParsedField {
  value: number | null;
  status: FieldStatus;
  reason?: string;
  /** Text of the row the value came from — shown to the user for context. */
  source?: string;
}

export interface ParsedTable {
  basis: { unit: BasisUnit; amount: number; detected: boolean; reason?: string };
  /** Serving size in g/ml if the table states it ("porcja 30 g"). */
  servingSize: number | null;
  fields: Record<NutrientKey, ParsedField>;
  rows: string[];
  /** Net weight/volume of the whole package, if it was visible. */
  packageSize?: number | null;
  productName?: string | null;
  /** EAN read from the photo (AI only), check digit verified. */
  barcode?: string | null;
  /**
   * The same table read from its „porcja” column (basis: 1 portion), when the
   * label has both columns — lets a ready meal be saved „as a whole” when its
   * weight is not printed.
   */
  portionTable?: ParsedTable | null;
}

export const LOW_CONFIDENCE = 0.8;

interface Row {
  text: string; // original text
  norm: string; // normalised for matching
  confidence: number;
}

/** Lowercase, strip Polish/European diacritics, fix common OCR digit confusions. */
export function normalizeText(s: string): string {
  let t = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss');
  // "1O,5" / "O,4" -> digits. Only inside number-like tokens.
  t = t.replace(/(?<=\d)[o](?=[\d.,])|(?<=[\d.,])[o](?=\d|\s*g\b)|\bo(?=[.,]\d)/g, '0');
  t = t.replace(/(?<=\d)[il](?=[\d.,])/g, '1');
  // "12, 5 g" -> "12,5 g"
  t = t.replace(/(\d)\s*([.,])\s+(\d)/g, '$1$2$3');
  return t.replace(/\s+/g, ' ').trim();
}

/** Merge OCR fragments into visual rows using bounding boxes when available. */
export function buildRows(lines: OcrLine[]): Row[] {
  const clean = lines.filter((l) => l.text && l.text.trim());
  const hasBoxes = clean.length > 0 && clean.every((l) => l.y != null && l.height != null && l.x != null);
  const toRow = (parts: OcrLine[]): Row => {
    const text = parts.map((p) => p.text.trim()).join(' ');
    const confs = parts.map((p) => (p.confidence == null ? 1 : p.confidence));
    return { text, norm: normalizeText(text), confidence: Math.min(...confs) };
  };
  if (!hasBoxes) return clean.map((l) => toRow([l]));

  const sorted = [...clean].sort((a, b) => a.y! + a.height! / 2 - (b.y! + b.height! / 2));
  const groups: { cy: number; h: number; parts: OcrLine[] }[] = [];
  for (const l of sorted) {
    const cy = l.y! + l.height! / 2;
    const g = groups[groups.length - 1];
    if (g && Math.abs(cy - g.cy) < 0.55 * Math.max(g.h, l.height!)) {
      g.parts.push(l);
      g.cy = (g.cy * (g.parts.length - 1) + cy) / g.parts.length;
      g.h = Math.max(g.h, l.height!);
    } else {
      groups.push({ cy, h: l.height!, parts: [l] });
    }
  }
  return groups.map((g) => toRow(g.parts.sort((a, b) => a.x! - b.x!)));
}

interface NumToken {
  value: number;
  unit: 'g' | 'mg' | 'kcal' | 'kj' | 'ml' | '%' | '';
  lessThan: boolean;
  raw: string;
}

const NUM_RE = /(<|&lt;|ponizej|mniej niz|less than)?\s*(\d+(?:[.,]\d+)*)\s*(kcal|kj|mg|ml|g\b|%)?/g;

export function extractNumbers(norm: string): NumToken[] {
  const out: NumToken[] = [];
  for (const m of norm.matchAll(NUM_RE)) {
    const value = parseDecimal(m[2]);
    if (value == null) continue;
    out.push({ value, unit: (m[3] ?? '') as NumToken['unit'], lessThan: !!m[1], raw: m[0].trim() });
  }
  return out;
}

type Matcher = { include: RegExp; exclude?: RegExp };

const MATCHERS: Record<Exclude<NutrientKey, 'kcal'>, Matcher> = {
  fat: {
    include: /tluszcz|\bfat\b|\bfett\b|grassi|matieres grasses|lipides|\btuk\b|\bgrasa/,
    exclude: /nasyc|saturat|gesatt|saturi|satures|kwas|nasycen|jednonienas|wielonienas|trans/,
  },
  carbs: {
    include: /weglowodan|carbohydrat|kohlenhydrat|carboidrat|glucides|sacharid|hidratos/,
    exclude: /cukr|sugar|zucker|zuccher|sucres|cukry/,
  },
  sugars: { include: /cukr|sugars?\b|zucker|zuccheri|sucres|azucares/, exclude: /alkohol|polyol|poliol/ },
  // OCR often reads "ł" as "t": Btonnik, Biatko.
  fiber: { include: /b[lt]onnik|fibre|fiber|ballaststoff|vlaknin|fibra/ },
  protein: { include: /bia[lt]k|protein|eiweiss|proteine|bilkovin|proteinas/ },
  salt: { include: /\bsol\b|\bsoli\b|\bsalt\b|\bsalz\b|\bsale\b|\bsel\b|\bsul\b/ },
};
const SODIUM_RE = /\bsod\b|sodium|natrium|\bsodu\b/;
const ENERGY_RE = /energ|wartosc energetyczna|\bkcal\b|\bkj\b|brennwert|valore energetico/;

/** Detects the column layout ("100 g" vs "porcja") and the basis unit. */
function detectBasis(rows: Row[]): { unit: BasisUnit; amount: number; detected: boolean; column: number; servingSize: number | null; portionColumn: number | null; reason?: string } {
  let servingSize: number | null = null;
  const all = rows.map((r) => r.norm).join(' \n ');
  const serv = /(?:porcj\w*|serving|portion|porz\w*)\s*(?:\(|=|:|-)?\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/.exec(all);
  // "30 g porcja" — but not the "100 g" column header followed by the "porcja" header.
  const servAfter = /(\d+(?:[.,]\d+)?)\s*(g|ml)\s*(?:\)|-)?\s*(?:porcj|serving|portion)/.exec(all);
  if (serv) servingSize = parseDecimal(serv[1]);
  else if (servAfter && parseDecimal(servAfter[1]) !== 100) servingSize = parseDecimal(servAfter[1]);

  const PORTION_HEADER = /porcj|serving|portion|porz/;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const has100 = /\b100\s*(g|ml)\b|\bw 100\b|per 100|na 100|pro 100|per 100\s*(g|ml)/.test(r.norm);
    if (!has100) continue;
    const unit: BasisUnit = /100\s*ml/.test(r.norm) ? 'ml' : 'g';
    const idx100 = r.norm.search(/100\s*(g|ml)|w 100|per 100|na 100|pro 100/);
    const idxPortion = r.norm.search(PORTION_HEADER);
    if (idxPortion >= 0) {
      const column = idxPortion < idx100 ? 1 : 0;
      return { unit, amount: 100, detected: true, column, servingSize, portionColumn: 1 - column };
    }
    // Headers recognised as separate lines ("w 100 g" / "w porcji 30 g"): a
    // portion header right after the 100 g one is the second column.
    const header = (x: Row | undefined) => !!x && PORTION_HEADER.test(x.norm) && !ENERGY_RE.test(x.norm) && extractNumbers(x.norm).filter((t) => t.unit !== '%').length <= 1;
    if (header(rows[i + 1]) || header(rows[i + 2])) return { unit, amount: 100, detected: true, column: 0, servingSize, portionColumn: 1 };
    return { unit, amount: 100, detected: true, column: 0, servingSize, portionColumn: null };
  }
  // Fallback: any mention of 100 ml / 100 g anywhere.
  if (/100\s*ml/.test(all)) return { unit: 'ml', amount: 100, detected: true, column: 0, servingSize, portionColumn: null };
  if (/100\s*g\b/.test(all)) return { unit: 'g', amount: 100, detected: true, column: 0, servingSize, portionColumn: null };
  if (/porcj|serving|portion/.test(all)) {
    return { unit: 'portion', amount: 1, detected: true, column: 0, servingSize, portionColumn: null, reason: 'Tabela podaje wartości tylko na porcję' };
  }
  return { unit: 'g', amount: 100, detected: false, column: 0, servingSize, portionColumn: null, reason: 'Nie znaleziono nagłówka „100 g / 100 ml” — sprawdź podstawę' };
}

function pickValue(tokens: NumToken[], column: number, allowed: NumToken['unit'][]): { token: NumToken; ambiguous: boolean; candidates: NumToken[] } | null {
  const candidates = tokens.filter((t) => allowed.includes(t.unit) && t.unit !== '%');
  if (candidates.length === 0) return null;
  const token = candidates[Math.min(column, candidates.length - 1)];
  return { token, ambiguous: column >= candidates.length, candidates };
}

/** "3,59" without a unit is very often "3,5 g" with the "g" misread as "9". */
function gReadAsNine(t: NumToken): number | null {
  if (t.unit !== '') return null;
  const m = /^(?:<\s*)?(\d+[.,]\d+)9$/.exec(t.raw.trim());
  return m ? parseDecimal(m[1]) : null;
}

/**
 * Cross-check a per-100 value with the per-portion column: lost decimal
 * commas ("1,2" -> "12") are the most dangerous OCR error because the value
 * still looks plausible on its own.
 */
function portionMismatch(per100: number, portionValue: number | null, servingSize: number | null, kcal = false): number | null {
  if (portionValue == null || !servingSize || servingSize <= 0) return null;
  const expected = (portionValue * 100) / servingSize;
  const tolerance = Math.max(kcal ? 6 : 0.25, 0.15 * Math.max(per100, expected));
  return Math.abs(per100 - expected) > tolerance ? expected : null;
}

function makeField(value: number | null, status: FieldStatus, source?: string, reason?: string): ParsedField {
  return { value, status, source, reason };
}

interface ColumnCheck {
  column: number;
  servingSize: number | null;
}

/**
 * Reads one column of the table; `cross` = the per-portion column used to catch
 * lost decimal commas. `strict`: a row without that column gives no value
 * (instead of the first number, flagged) — used for the optional portion column.
 */
function readFields(rows: Row[], column: number, cross: ColumnCheck | null, threshold: number, strict = false): Record<NutrientKey, ParsedField> {
  const fields = {} as Record<NutrientKey, ParsedField>;
  for (const k of NUTRIENT_KEYS) fields[k] = makeField(null, 'missing');
  const lowConf = (r: Row) => r.confidence < threshold;

  // ---- Energy: kcal may be on the energy row or on the next row. ----
  let kcalField: ParsedField | null = null;
  let kjValue: { v: number; row: Row } | null = null;
  rows.forEach((r, i) => {
    if (kcalField) return;
    const isEnergyRow = ENERGY_RE.test(r.norm);
    if (!isEnergyRow) return;
    const scope = [r, rows[i + 1]].filter(Boolean) as Row[];
    for (const sr of scope) {
      if (sr !== r && MATCHERS.fat.include.test(sr.norm)) break; // next nutrient started
      const toks = extractNumbers(sr.norm);
      const kcal = pickValue(toks, column, ['kcal']);
      if (kcal && !(strict && kcal.ambiguous)) {
        const reasons: string[] = [];
        if (lowConf(sr)) reasons.push('niska pewność OCR');
        if (kcal.ambiguous) reasons.push('nie wiadomo, z której kolumny');
        if (cross) {
          const other = kcal.candidates[cross.column];
          const exp = portionMismatch(kcal.token.value, other ? other.value : null, cross.servingSize, true);
          if (exp != null) reasons.push(`nie zgadza się z kolumną porcji (≈ ${Math.round(exp)} kcal)`);
        }
        kcalField = makeField(kcal.token.value, reasons.length ? 'review' : 'ok', sr.text, reasons.join(', ') || undefined);
        return;
      }
      const kj = pickValue(toks, column, ['kj']);
      if (kj && !(strict && kj.ambiguous) && !kjValue) kjValue = { v: kj.token.value, row: sr };
    }
  });
  if (kcalField) fields.kcal = kcalField;
  else if (kjValue) {
    const kv = kjValue as { v: number; row: Row };
    fields.kcal = makeField(Math.round(kv.v / KJ_PER_KCAL), 'review', kv.row.text, 'Przeliczono z kJ — potwierdź');
  }

  // ---- Remaining nutrients ----
  const order: Exclude<NutrientKey, 'kcal'>[] = ['fat', 'carbs', 'sugars', 'fiber', 'protein', 'salt'];
  let sodium: { v: number; row: Row } | null = null;

  rows.forEach((r, i) => {
    if (SODIUM_RE.test(r.norm) && !MATCHERS.salt.include.test(r.norm)) {
      const t = pickValue(extractNumbers(r.norm), column, ['g', 'mg', '']);
      if (t && !(strict && t.ambiguous)) sodium = { v: t.token.unit === 'mg' ? t.token.value / 1000 : t.token.value, row: r };
      return;
    }
    for (const key of order) {
      const m = MATCHERS[key];
      if (!m.include.test(r.norm) || (m.exclude && m.exclude.test(r.norm))) continue;
      if (fields[key].status !== 'missing') continue; // first match wins
      // Label-only row: values may sit on the next row (narrow tables).
      let source = r;
      let toks = extractNumbers(r.norm.replace(/\b100\s*(g|ml)\b/g, ' '));
      if (!toks.some((t) => t.unit !== '%') && rows[i + 1] && !/[a-z]{4,}/.test(rows[i + 1].norm.replace(/\b(kcal|kj|mg|ml|g)\b/g, ''))) {
        source = rows[i + 1];
        toks = extractNumbers(source.norm);
      }
      const picked = pickValue(toks, column, ['g', 'mg', '']);
      if (!picked || (strict && picked.ambiguous)) continue;
      let value = picked.token.unit === 'mg' ? picked.token.value / 1000 : picked.token.value;
      const reasons: string[] = [];
      const nine = gReadAsNine(picked.token);
      if (nine != null) {
        value = nine;
        reasons.push(`odczytano „${picked.token.raw}” — prawdopodobnie ${String(nine).replace('.', ',')} g`);
      } else if (picked.token.unit === '') reasons.push('brak jednostki przy liczbie');
      if (cross) {
        const other = picked.candidates[cross.column];
        const otherValue = other ? gReadAsNine(other) ?? (other.unit === 'mg' ? other.value / 1000 : other.value) : null;
        const exp = portionMismatch(value, otherValue, cross.servingSize);
        if (exp != null) reasons.push(`nie zgadza się z kolumną porcji (≈ ${String(Math.round(exp * 10) / 10).replace('.', ',')} g)`);
      }
      if (picked.token.lessThan) reasons.push(`podano jako „< ${String(value).replace('.', ',')}”`);
      if (lowConf(source) || lowConf(r)) reasons.push('niska pewność OCR');
      if (picked.ambiguous) reasons.push('nie wiadomo, z której kolumny');
      if (picked.token.unit === 'mg') reasons.push('przeliczono z mg');
      value = Math.round(value * 1000) / 1000;
      fields[key] = makeField(value, reasons.length ? 'review' : 'ok', source.text, reasons.join(', ') || undefined);
      break; // one nutrient per row
    }
  });

  if (fields.salt.status === 'missing' && sodium) {
    const s = sodium as { v: number; row: Row };
    fields.salt = makeField(Math.round(s.v * 2.5 * 100) / 100, 'review', s.row.text, 'Wyliczono z sodu (× 2,5) — potwierdź');
  }
  return fields;
}

export function parseNutritionTable(lines: OcrLine[], opts: { lowConfidence?: number } = {}): ParsedTable {
  const threshold = opts.lowConfidence ?? LOW_CONFIDENCE;
  const rows = buildRows(lines);
  const basis = detectBasis(rows);
  const cross = basis.portionColumn != null ? { column: basis.portionColumn, servingSize: basis.servingSize } : null;
  const fields = readFields(rows, basis.column, cross, threshold);
  const portionTable = basis.portionColumn != null && basis.unit !== 'portion'
    ? portionTableOf(readFields(rows, basis.portionColumn, null, threshold, true), basis.servingSize)
    : null;

  return finalizeTable({
    basis: { unit: basis.unit, amount: basis.amount, detected: basis.detected, reason: basis.reason },
    servingSize: basis.servingSize,
    fields,
    rows: rows.map((r) => r.text),
    portionTable,
  });
}

/** Fields read from the „porcja” column → a table on the basis of 1 portion (null when too little was read). */
export function portionTableOf(fields: Record<NutrientKey, ParsedField>, servingSize: number | null): ParsedTable | null {
  const found = NUTRIENT_KEYS.filter((k) => fields[k].value != null).length;
  if (found < 2 || fields.kcal.value == null) return null;
  return finalizeTable({ basis: { unit: 'portion', amount: 1, detected: true }, servingSize, fields, rows: [] });
}

/**
 * Weight of the portion implied by the two columns (portion kcal ÷ kcal per
 * 100). Only an estimate for display — never stored as a printed value.
 */
export function impliedPortionSize(table: ParsedTable): number | null {
  const per100 = table.fields.kcal.value;
  const portion = table.portionTable?.fields.kcal.value;
  if (table.basis.unit === 'portion' || !per100 || !portion || per100 < 20) return null;
  const size = (portion / per100) * 100;
  return size >= 5 && size <= 3000 ? Math.round(size / 5) * 5 : null;
}

/** Highest value that can physically appear on a label for the given basis. */
function physicalLimit(key: NutrientKey, unit: BasisUnit, servingSize: number | null): number {
  const per100 = key === 'kcal' ? 900 : 100;
  if (unit !== 'portion') return per100;
  // Per portion: scale by the portion size if known, otherwise a generous cap.
  return servingSize ? (per100 * servingSize) / 100 : key === 'kcal' ? 2500 : 250;
}

/**
 * Shared final pass for every recognition engine:
 *  1. values that cannot exist (e.g. 9900 kcal or 3000 g of salt per 100 g)
 *     are discarded — the field stays empty and must be filled in by hand;
 *  2. cross-field plausibility issues flag the involved fields for review.
 */
export function finalizeTable(table: ParsedTable): ParsedTable {
  const { fields, basis } = table;
  for (const k of NUTRIENT_KEYS) {
    const f = fields[k];
    if (f.value == null) continue;
    const limit = physicalLimit(k, basis.unit, table.servingSize);
    if (!Number.isFinite(f.value) || f.value < 0 || f.value > limit) {
      const shown = String(f.value).replace('.', ',');
      fields[k] = {
        value: null,
        status: 'review',
        source: f.source,
        reason: `Odczytano „${shown}” — to niemożliwe ${basis.unit === 'portion' ? 'na porcję' : `na 100 ${basis.unit}`}. Wpisz wartość z opakowania.`,
      };
    }
  }
  const nutrients: Nutrients = emptyNutrients();
  for (const k of NUTRIENT_KEYS) nutrients[k] = fields[k].value;
  const issues = validateReference({ unit: basis.unit, amount: basis.amount, nutrients });
  for (const issue of issues) {
    if (issue.field === 'general') {
      for (const k of ['protein', 'carbs', 'fat'] as NutrientKey[]) flag(fields[k], issue.message);
    } else if (fields[issue.field].value != null) {
      flag(fields[issue.field], issue.message);
      if (issue.field === 'kcal') for (const k of ['protein', 'carbs', 'fat'] as NutrientKey[]) flag(fields[k], 'sprawdź razem z kaloriami');
    }
  }
  return table;
}

function flag(f: ParsedField, reason: string) {
  if (f.value == null) return;
  f.status = 'review';
  f.reason = f.reason ? `${f.reason}; ${reason}` : reason;
}

/** True when every found value has been confirmed by a clean read. */
export function needsReview(t: ParsedTable): boolean {
  return !t.basis.detected || NUTRIENT_KEYS.some((k) => t.fields[k].status === 'review');
}
