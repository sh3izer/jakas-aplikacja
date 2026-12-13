/**
 * Builds the offline pack of Polish products from the official Open Food Facts
 * data export (no scraping — the export is published for exactly this use).
 *
 *   node scripts/build-off-pack.mts                 # downloads the export (~1 GB, streamed)
 *   node scripts/build-off-pack.mts export.csv.gz   # or a local copy (.csv or .csv.gz)
 *   node scripts/build-off-pack.mts <src> <outDir>  # default outDir: public/off
 *
 * Output: <outDir>/meta.json and <outDir>/00.json … 99.json (see src/core/offPack.ts).
 * Run monthly by .github/workflows/off-pack.yml.
 * Data: Open Food Facts, Open Database License (ODbL) — attribution in the app.
 */
import { createReadStream, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { join } from 'node:path';
import { PACK_SHARDS, type PackMeta, type PackRecord, columnIndex, rowToRecord, shardOf } from '../src/core/offPack.ts';

const EXPORT_URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
const src = process.argv[2] || EXPORT_URL;
const outDir = process.argv[3] || join(import.meta.dirname, '..', 'public', 'off');

async function open(): Promise<NodeJS.ReadableStream> {
  let stream: NodeJS.ReadableStream;
  if (/^https?:\/\//.test(src)) {
    const res = await fetch(src, { headers: { 'User-Agent': 'Kes-offline-pack/1.0 (personal calorie app; monthly)' } });
    if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
    stream = Readable.fromWeb(res.body as never);
  } else {
    stream = createReadStream(src);
  }
  return src.endsWith('.gz') ? stream.pipe(createGunzip()) : stream;
}

const shards: Map<string, PackRecord>[] = Array.from({ length: PACK_SHARDS }, () => new Map());
let rows = 0;
let kept = 0;
let idx: ReturnType<typeof columnIndex> | null = null;
const started = Date.now();

const lines = createInterface({ input: await open(), crlfDelay: Infinity });
for await (const line of lines) {
  const cols = line.split('\t');
  if (!idx) {
    idx = columnIndex(cols);
    continue;
  }
  rows++;
  if (rows % 500_000 === 0) console.log(`${rows} rows, ${kept} kept (${Math.round((Date.now() - started) / 1000)} s)`);
  const hit = rowToRecord(cols, idx);
  if (!hit) continue;
  const [code, rec] = hit;
  const shard = shards[Number(shardOf(code))];
  if (!shard.has(code)) kept++;
  shard.set(code, rec);
}
if (!idx) throw new Error('Empty export');
if (kept < 1000 && !process.env.ALLOW_SMALL_PACK) throw new Error(`Only ${kept} products — refusing to replace the pack (set ALLOW_SMALL_PACK=1 for tests)`);

mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (/^\d\d\.json$|^meta\.json$/.test(f)) rmSync(join(outDir, f));
const hash = createHash('sha256');
shards.forEach((m, i) => {
  const obj = Object.fromEntries([...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
  const json = JSON.stringify(obj);
  hash.update(json);
  writeFileSync(join(outDir, `${String(i).padStart(2, '0')}.json`), json);
});
const meta: PackMeta = {
  version: hash.digest('hex').slice(0, 12),
  updatedAt: new Date().toISOString(),
  count: kept,
  shards: PACK_SHARDS,
  source: 'Open Food Facts — https://world.openfoodfacts.org',
  license: 'Open Database License (ODbL) 1.0',
};
writeFileSync(join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(`Done: ${kept} products from ${rows} rows → ${outDir} (version ${meta.version})`);
