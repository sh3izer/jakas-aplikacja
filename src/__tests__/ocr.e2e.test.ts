/**
 * @jest-environment node
 *
 * End-to-end OCR: real Tesseract.js engine with the same Polish/English
 * models the PWA ships (public/ocr/lang), on rendered nutrition tables,
 * followed by the app's parser. A value may only differ from the truth if it
 * is flagged for user review.
 */
import path from 'node:path';
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { OcrLine, parseNutritionTable } from '../core/ocr/parseNutritionTable';

jest.setTimeout(120_000);

let worker: Worker;
beforeAll(async () => {
  worker = await createWorker(['pol', 'eng'], 1, { langPath: path.join(__dirname, '../../public/ocr/lang'), gzip: false, cacheMethod: 'none' });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, preserve_interword_spaces: '1' });
});
afterAll(async () => {
  await worker?.terminate();
});

async function ocr(file: string): Promise<OcrLine[]> {
  const { data } = await worker.recognize(path.join(__dirname, 'fixtures', file), {}, { blocks: true, text: false });
  const lines: OcrLine[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    lines.push({ text: l.text.trim(), confidence: l.confidence / 100, x: l.bbox.x0, y: l.bbox.y0, width: l.bbox.x1 - l.bbox.x0, height: l.bbox.y1 - l.bbox.y0 });
  }
  return lines;
}

const cases: [string, 'g' | 'ml', Record<string, number>][] = [
  ['pl-100g-porcja.png', 'g', { kcal: 368, fat: 6.5, carbs: 60, sugars: 1.2, fiber: 9.8, protein: 13, salt: 0.02 }],
  ['pl-napoj-100ml.png', 'ml', { kcal: 42, fat: 0, carbs: 10.6, sugars: 10.6, protein: 0, salt: 0 }],
  ['pl-bez-ramek.png', 'g', { kcal: 250, fat: 12, carbs: 3.5, sugars: 3.5, protein: 32, salt: 1.6 }],
];

describe.each(cases)('%s', (file, unit, expected) => {
  it('reads the values or flags them for review', async () => {
    const t = parseNutritionTable(await ocr(file), { lowConfidence: 0.7 });
    expect(t.basis.unit).toBe(unit);
    for (const [k, v] of Object.entries(expected)) {
      const f = t.fields[k as keyof typeof t.fields];
      if (f.status !== 'review') expect({ [k]: f.value }).toEqual({ [k]: v });
    }
    // Sanity: most fields should be read correctly on a clean image.
    const correct = Object.entries(expected).filter(([k, v]) => t.fields[k as keyof typeof t.fields].value === v).length;
    expect(correct).toBeGreaterThanOrEqual(Object.keys(expected).length - 1);
  });
});
