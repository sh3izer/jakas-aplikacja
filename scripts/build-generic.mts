/**
 * Builds data/generic/pl.json — basic foods (vegetables, fruit, grains, …)
 * with values from USDA FoodData Central, SR Legacy (public domain, CC0).
 * The list of foods and their Polish names is data/generic/foods.json; every
 * value comes from the official USDA files, none is typed in by hand.
 *
 *   node scripts/build-generic.mts <dir with SR Legacy CSV files>
 *
 * Run by .github/workflows/generic-foods.yml (downloads and unzips the data).
 *
 * Carbohydrates: USDA gives "carbohydrate by difference", which includes
 * fibre; EU labels (and this app) use carbohydrates without fibre, so fibre is
 * subtracted when it is known.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/build-generic.mts <sr-legacy-csv-dir>');
const root = join(import.meta.dirname, '..');

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const csv = (name: string) => parseCsv(readFileSync(join(dir, name), 'utf8'));

interface Wanted { id: string; name: string; aliases?: string[]; usda: string; match?: string[]; piece?: boolean }
const wanted: Wanted[] = JSON.parse(readFileSync(join(root, 'data/generic/foods.json'), 'utf8')).items;

const foods = csv('food.csv');
const nutrientNbr = new Map(csv('nutrient.csv').map((n) => [n.id, n.nutrient_nbr]));
// SR nutrient numbers: energy kcal, protein, fat, carbohydrate (by difference), fibre, sugars, sodium (mg).
const NBR: Record<string, string> = { '208': 'kcal', '203': 'protein', '204': 'fat', '205': 'carbsByDiff', '291': 'fiber', '269': 'sugars', '307': 'sodium' };

const misses: string[] = [];
const chosen = new Map<string, { fdcId: string; description: string }>();
for (const w of wanted) {
  const exact = foods.find((f) => f.description === w.usda);
  const candidates = w.match
    ? foods.filter((f) => w.match!.every((m) => f.description.toLowerCase().includes(m.toLowerCase())))
    : foods.filter((f) => f.description.startsWith(w.usda));
  const hit = exact ?? candidates.sort((a, b) => a.description.length - b.description.length)[0];
  if (!hit) {
    const word = (w.match?.[0] ?? w.usda.split(/[ ,]/)[0]).toLowerCase();
    const near = foods.filter((f) => f.description.toLowerCase().includes(word) && f.description.includes('raw')).slice(0, 12).map((f) => `      ${f.description}`);
    misses.push(`  ${w.id}: "${w.usda}" not found. Similar:\n${near.join('\n') || '      (none)'}`);
    continue;
  }
  chosen.set(w.id, { fdcId: hit.fdc_id, description: hit.description });
}
if (misses.length) {
  console.error(`Not found in USDA SR Legacy (${misses.length}):\n${misses.join('\n')}`);
  process.exit(1);
}

const ids = new Set([...chosen.values()].map((c) => c.fdcId));
const values = new Map<string, Record<string, number>>();
for (const fn of csv('food_nutrient.csv')) {
  if (!ids.has(fn.fdc_id)) continue;
  const key = NBR[nutrientNbr.get(fn.nutrient_id) ?? ''];
  if (!key || fn.amount === '') continue;
  const v = Number(fn.amount);
  if (!Number.isFinite(v)) continue;
  const rec = values.get(fn.fdc_id) ?? {};
  rec[key] = v;
  values.set(fn.fdc_id, rec);
}

// One typical piece (medium, else large, else small) for fruit and vegetables.
const pieces = new Map<string, { label: string; size: number }>();
const SIZE_LABEL: Record<string, string> = { medium: 'średnia sztuka', large: 'duża sztuka', small: 'mała sztuka' };
const portions = csv('food_portion.csv').filter((p) => ids.has(p.fdc_id) && Number(p.amount) === 1 && Number(p.gram_weight) > 0);
for (const size of ['medium', 'large', 'small']) {
  for (const p of portions) {
    const text = `${p.modifier} ${p.portion_description}`.trim().toLowerCase();
    if (!pieces.has(p.fdc_id) && new RegExp(`^${size}\\b`).test(text)) pieces.set(p.fdc_id, { label: SIZE_LABEL[size], size: Math.round(Number(p.gram_weight)) });
  }
}

const r1 = (n: number | undefined, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);
const items = wanted.map((w) => {
  const c = chosen.get(w.id)!;
  const v = values.get(c.fdcId) ?? {};
  if (v.kcal == null) throw new Error(`${w.id}: no energy value in USDA data (${c.description})`);
  const carbs = v.carbsByDiff == null ? null : Math.max(0, v.carbsByDiff - (v.fiber ?? 0));
  const piece = w.piece ? pieces.get(c.fdcId) : undefined;
  return {
    id: w.id,
    name: w.name,
    aliases: w.aliases ?? [],
    fdcId: Number(c.fdcId),
    usda: c.description,
    nutrients: {
      kcal: r1(v.kcal, 0),
      protein: r1(v.protein),
      carbs: r1(carbs ?? undefined),
      sugars: r1(v.sugars),
      fat: r1(v.fat),
      fiber: r1(v.fiber),
      salt: v.sodium == null ? null : r1((v.sodium / 1000) * 2.5, 2),
    },
    ...(piece ? { piece } : {}),
  };
});

const today = new Date().toISOString().slice(0, 10);
const out = {
  schema: 1,
  version: Number(today.replace(/-/g, '')),
  updated_at: today,
  source: 'USDA FoodData Central, SR Legacy — https://fdc.nal.usda.gov',
  license: 'Public domain (CC0 1.0)',
  items,
};
writeFileSync(join(root, 'data/generic/pl.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`Done: ${items.length} foods, ${items.filter((i) => i.piece).length} with a typical piece size`);
for (const i of items) console.log(`  ${i.name.padEnd(36)} ${String(i.nutrients.kcal).padStart(4)} kcal  ← ${i.usda}${i.piece ? `  [${i.piece.label} ${i.piece.size} g]` : ''}`);
