/**
 * Nutrition table pasted as plain text — typically from iOS Live Text
 * ("Scan Text" in a text field, or copy from the Photos app). Apple's text
 * recognition is very accurate, but a table can come out in different orders:
 *
 *   rows     "Tłuszcz 6,5 g 2,0 g"                    (one table row per line)
 *   cells    "Tłuszcz" / "6,5 g" / "2,0 g" / "Białko"  (row by row, one cell per line)
 *   columns  all labels first, then all values of the 1st column, then the 2nd
 *
 * The text is rebuilt into rows and handed to the same parser as camera OCR,
 * followed by the same plausibility checks. In "columns" layout the pairing
 * of labels and values is a guess, so every value is flagged for review.
 */
import { NUTRIENT_KEYS } from '../nutrition';
import { type OcrLine, type ParsedTable, finalizeTable, normalizeText, parseNutritionTable } from './parseNutritionTable';

export type PasteLayout = 'rows' | 'cells' | 'columns';

const HEADER_RE = /\b100\s*(g|ml)\b|porcj|portion|serving/;

/** Only numbers and units, e.g. "6,5 g", "1554 kJ / 368 kcal", "< 0,5 g", "12%". */
function isValueLine(norm: string): boolean {
  if (!/\d/.test(norm)) return false;
  const rest = norm.replace(/(<|ponizej)?\s*\d+(?:[.,]\d+)*\s*(kcal|kj|mg|ml|g|%)?/g, '').replace(/[\s/()*;:=,.\-–]+/g, '');
  return rest.length === 0;
}

function isLabelLine(norm: string): boolean {
  return /[a-z]{3,}/.test(norm) && !/\d/.test(norm.replace(/\b100\s*(g|ml)\b/g, ''));
}

/** A "kJ" line directly followed by a "kcal" line is one energy cell. */
function mergeEnergy(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = normalizeText(lines[i]);
    const b = i + 1 < lines.length ? normalizeText(lines[i + 1]) : '';
    if (isValueLine(a) && /kj/.test(a) && !/kcal/.test(a) && isValueLine(b) && /kcal/.test(b) && !/kj/.test(b)) {
      out.push(`${lines[i]} / ${lines[i + 1]}`);
      i++;
    } else out.push(lines[i]);
  }
  return out;
}

export function rowsFromPastedText(text: string): { rows: string[]; layout: PasteLayout } {
  const lines = mergeEnergy(text.split(/\r?\n/).map((l) => l.replace(/\t/g, ' ').trim()).filter(Boolean));
  const kinds = lines.map((l) => {
    const n = normalizeText(l);
    if (isValueLine(n)) return 'value' as const;
    // "w 100 g", "porcja 30 g", "100 ml": column headers (at most one other word).
    if (HEADER_RE.test(n) && (n.replace(/\d+(?:[.,]\d+)?\s*(g|ml)\b/g, '').match(/[a-z]{4,}/g) ?? []).length <= 1) return 'header' as const;
    if (isLabelLine(n)) return 'label' as const;
    return 'mixed' as const;
  });

  // Rows: most lines already carry a label and its numbers.
  const mixed = kinds.filter((k) => k === 'mixed').length;
  const labels = kinds.filter((k) => k === 'label').length;
  if (mixed >= 3 && mixed >= labels) return { rows: lines, layout: 'rows' };

  // Columns: a run of ≥3 labels followed by a block of values whose size is a
  // whole multiple of the number of labels.
  let best: { start: number; end: number } | null = null;
  for (let i = 0; i < lines.length; ) {
    if (kinds[i] !== 'label') { i++; continue; }
    let j = i;
    while (j < lines.length && kinds[j] === 'label') j++;
    if (j - i >= 3 && (!best || j - i > best.end - best.start)) best = { start: i, end: j };
    i = j;
  }
  if (best) {
    const L = best.end - best.start;
    const headers: string[] = [];
    let k = best.end;
    while (k < lines.length && kinds[k] === 'header') headers.push(lines[k++]);
    const values: string[] = [];
    while (k < lines.length && (kinds[k] === 'value' || kinds[k] === 'header')) (kinds[k] === 'header' ? headers : values).push(lines[k++]);
    // The label run may start with a title ("Wartość odżywcza") that has no
    // value: try dropping up to two leading labels.
    for (let drop = 0; drop <= Math.min(2, L - 3); drop++) {
      const n = L - drop;
      const cols = values.length / n;
      if (values.length < n || !Number.isInteger(cols) || cols > 3) continue;
      const first = best.start + drop;
      const rows = [...lines.slice(0, first).filter((_, i) => kinds[i] !== 'value'), ...(headers.length ? [headers.join('  ')] : [])];
      for (let r = 0; r < n; r++) {
        const cells = [lines[first + r]];
        for (let c = 0; c < cols; c++) cells.push(values[c * n + r]);
        rows.push(cells.join('  '));
      }
      return { rows, layout: 'columns' };
    }
  }

  // Cells: attach value lines to the preceding label.
  const rows: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const joinHeader = kinds[i] === 'header' && kinds[i - 1] === 'header';
    if (joinHeader || (kinds[i] === 'value' && rows.length && (kinds[i - 1] === 'label' || kinds[i - 1] === 'value' || kinds[i - 1] === 'header'))) {
      rows[rows.length - 1] += `  ${lines[i]}`;
    } else rows.push(lines[i]);
  }
  return { rows, layout: 'cells' };
}

export function parsePastedTable(text: string): ParsedTable & { layout: PasteLayout } {
  const { rows, layout } = rowsFromPastedText(text);
  // No bounding boxes: one line = one row. Apple's recognition is reliable, so
  // confidence is high; uncertainty comes from the layout instead.
  const lines: OcrLine[] = rows.map((r) => ({ text: r, confidence: 0.95 }));
  const table = parseNutritionTable(lines);
  if (layout === 'columns') {
    for (const k of NUTRIENT_KEYS) {
      const f = table.fields[k];
      if (f.value == null) continue;
      f.status = 'review';
      f.reason = f.reason ? `${f.reason}; kolumny dopasowane automatycznie` : 'Kolumny dopasowane automatycznie — porównaj z opakowaniem';
    }
  }
  return { ...finalizeTable(table), layout };
}
