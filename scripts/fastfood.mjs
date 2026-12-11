#!/usr/bin/env node
/**
 * Admin tool for the Polish fast food catalogue (data/fastfood/pl.json).
 *
 *   node scripts/fastfood.mjs validate            # schema + data policy check (CI)
 *   node scripts/fastfood.mjs stale [days=90]     # items needing (re)verification
 *   node scripts/fastfood.mjs set <id> <file.json> # update one item from a JSON patch, bumps version
 *   node scripts/fastfood.mjs add <file.json>     # add a new item, bumps version
 *
 * A patch for `set` must contain the official values and their source, e.g.:
 * { "status": "verified", "portion_g": 250, "source": "Tabela wartości odżywczych KFC Polska",
 *   "source_url": "https://...", "verified_at": "2026-12-11",
 *   "per_portion": { "kcal": 0, "protein": 0, "carbs": 0, "sugars": 0, "fat": 0, "fiber": 0, "salt": 0 } }
 * (numbers above are placeholders — copy real values from the official source).
 *
 * Requires Node >= 22.18 (runs the TypeScript validator directly).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { validateCatalog, staleItems } from '../src/core/fastfood/validate.ts';

const FILE = new URL('../data/fastfood/pl.json', import.meta.url);
const load = () => JSON.parse(readFileSync(FILE, 'utf8'));
const today = () => new Date().toISOString().slice(0, 10);

function save(cat) {
  cat.version += 1;
  cat.updated_at = today();
  const errors = validateCatalog(cat);
  if (errors.length) {
    for (const e of errors) console.error(`✗ ${e.path}: ${e.message}`);
    process.exit(1);
  }
  writeFileSync(FILE, JSON.stringify(cat, null, 2) + '\n');
  console.log(`✓ saved version ${cat.version}`);
}

const [cmd, ...args] = process.argv.slice(2);
const cat = load();

switch (cmd) {
  case 'validate': {
    const errors = validateCatalog(cat);
    for (const e of errors) console.error(`✗ ${e.path}: ${e.message}`);
    const verified = cat.items.filter((i) => i.status === 'verified').length;
    console.log(`${errors.length ? '✗' : '✓'} ${cat.items.length} items (${verified} verified, ${cat.items.length - verified} unverified), version ${cat.version}`);
    process.exit(errors.length ? 1 : 0);
  }
  case 'stale': {
    const days = Number(args[0] ?? 90);
    const list = staleItems(cat, today(), days);
    console.log(`${list.length} item(s) not verified in the last ${days} days:`);
    for (const i of list) console.log(`- ${i.id.padEnd(32)} ${i.chain} — ${i.name} (${i.verified_at ?? 'never'})`);
    break;
  }
  case 'set': {
    const [id, file] = args;
    const idx = cat.items.findIndex((i) => i.id === id);
    if (idx < 0) throw new Error(`no item ${id}`);
    cat.items[idx] = { ...cat.items[idx], ...JSON.parse(readFileSync(file, 'utf8')), id };
    save(cat);
    break;
  }
  case 'add': {
    const item = JSON.parse(readFileSync(args[0], 'utf8'));
    cat.items.push(item);
    save(cat);
    break;
  }
  default:
    console.log('usage: validate | stale [days] | set <id> <patch.json> | add <item.json>');
    process.exit(cmd ? 1 : 0);
}
