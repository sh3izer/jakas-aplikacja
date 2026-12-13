/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { MIGRATIONS, migrate } from '../db/schema';
import { Repo, entryNutrients } from '../db/repo';
import { emptyNutrients, sumNutrients } from '../core/nutrition';
import type { Product } from '../core/types';
import catalog from '../../data/fastfood/pl.json';
import type { FastFoodCatalog } from '../core/fastfood/validate';

const product = (over: Partial<Product> = {}): Product => ({
  id: 'p1', name: 'Ryż basmati', brand: null, barcode: null, source: 'user', status: 'user', unit: 'g', refAmount: 100,
  nutrients: { ...emptyNutrients(), kcal: 350, protein: 8, carbs: 78, fat: 1 }, servings: [], sourceUrl: null, verifiedAt: null,
  favorite: false, userModified: false, lastUsedAt: null, createdAt: 1, updatedAt: 1, ...over,
});

async function setup() {
  const db = createTestDb();
  await migrate(db);
  return new Repo(db);
}

describe('migrations', () => {
  it('are idempotent', async () => {
    const db = createTestDb();
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    expect(await migrate(db)).toBe(MIGRATIONS.length);
  });

  it('upgrade from version 1 keeps data and adds the GI columns', async () => {
    const db = createTestDb();
    await db.execAsync(MIGRATIONS[0]);
    await db.execAsync('PRAGMA user_version = 1');
    await db.runAsync(
      `INSERT INTO products (id, name, search, source, status, unit, ref_amount, kcal, servings, created_at, updated_at) VALUES ('old', 'Stary', 'stary', 'user', 'user', 'g', 100, 100, '[]', 1, 1)`,
    );
    expect(await migrate(db)).toBe(2);
    const p = await new Repo(db).getProduct('old');
    expect(p).toMatchObject({ name: 'Stary', gi: null });
  });
});

describe('glycemic index', () => {
  it('is stored, snapshotted on entries and kept when an update does not touch it', async () => {
    const repo = await setup();
    await repo.upsertProduct(product({ gi: 58 }));
    // e.g. a catalogue/OFF refresh without the field must not wipe the user's GI
    await repo.upsertProduct(product({ name: 'Ryż basmati (OFF)' }));
    const p = (await repo.getProduct('p1'))!;
    expect(p.gi).toBe(58);
    const e = await repo.addEntry({ day: '2026-12-11', product: p, quantity: 150 });
    expect((await repo.getEntry(e.id))!.gi).toBe(58);
    const copied = await repo.copyEntries([e.id], '2026-12-12');
    expect(copied).toBe(1);
    expect((await repo.entriesForDay('2026-12-12'))[0].gi).toBe(58);
    // explicit null clears it
    await repo.upsertProduct(product({ gi: null }));
    expect((await repo.getProduct('p1'))!.gi).toBeNull();
  });
});

describe('entries & daily balance', () => {
  it('adds an entry and derives nutrients from the snapshot', async () => {
    const repo = await setup();
    await repo.upsertProduct(product());
    const e = await repo.addEntry({ day: '2026-12-11', product: (await repo.getProduct('p1'))!, quantity: 150 });
    const n = entryNutrients(e);
    expect(n.kcal).toBe(525);
    expect(n.protein).toBe(12);
    const stored = (await repo.entriesForDay('2026-12-11'))[0];
    expect(entryNutrients(stored)).toEqual(n);
    expect((await repo.recentProducts())[0].id).toBe('p1');
  });

  it('editing the quantity never compounds (no double conversion)', async () => {
    const repo = await setup();
    await repo.upsertProduct(product());
    const e = await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 100 });
    await repo.updateEntryQuantity(e.id, 200);
    await repo.updateEntryQuantity(e.id, 200);
    await repo.updateEntryQuantity(e.id, 50);
    expect(entryNutrients((await repo.getEntry(e.id))!).kcal).toBe(175);
  });

  it('snapshots values: later product edits do not change history', async () => {
    const repo = await setup();
    await repo.upsertProduct(product());
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 100 });
    await repo.upsertProduct(product({ nutrients: { ...emptyNutrients(), kcal: 999 } }));
    expect(entryNutrients((await repo.entriesForDay('2026-12-11'))[0]).kcal).toBe(350);
  });

  it('keeps days separate and sums a day', async () => {
    const repo = await setup();
    await repo.upsertProduct(product());
    await repo.addEntry({ day: '2026-12-10', product: product(), quantity: 100 });
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 100 });
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 50 });
    const day = await repo.entriesForDay('2026-12-11');
    expect(day).toHaveLength(2);
    expect(sumNutrients(day.map(entryNutrients)).values.kcal).toBe(525);
    expect([...(await repo.daysWithEntries('2026-12-01', '2026-12-31'))].sort()).toEqual(['2026-12-10', '2026-12-11']);
  });

  it('deletes entries', async () => {
    const repo = await setup();
    const e = await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 100 });
    await repo.deleteEntry(e.id);
    expect(await repo.entriesForDay('2026-12-11')).toEqual([]);
  });

  it('rejects invalid quantities and products without kcal', async () => {
    const repo = await setup();
    await expect(repo.addEntry({ day: '2026-12-11', product: product(), quantity: 0 })).rejects.toThrow();
    await expect(repo.addEntry({ day: '2026-12-11', product: product(), quantity: NaN })).rejects.toThrow();
    await expect(repo.addEntry({ day: '2026-12-11', product: product({ nutrients: emptyNutrients() }), quantity: 10 })).rejects.toThrow(/energetycznej/);
  });

  it('copies a whole day including groups', async () => {
    const repo = await setup();
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 100, groupId: 'g1', groupName: 'Śniadanie' });
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 20, groupId: 'g1', groupName: 'Śniadanie' });
    await repo.addEntry({ day: '2026-12-11', product: product(), quantity: 30 });
    expect(await repo.copyDay('2026-12-11', '2026-12-12')).toBe(3);
    const copied = await repo.entriesForDay('2026-12-12');
    expect(copied).toHaveLength(3);
    const groups = new Set(copied.filter((e) => e.groupId).map((e) => e.groupId));
    expect(groups.size).toBe(1);
    expect([...groups][0]).not.toBe('g1');
    expect(await repo.entriesForDay('2026-12-11')).toHaveLength(3);
  });
});

describe('products', () => {
  it('searches without diacritics and by brand', async () => {
    const repo = await setup();
    await repo.upsertProduct(product({ id: 'a', name: 'Pierś z kurczaka' }));
    await repo.upsertProduct(product({ id: 'b', name: 'Twaróg półtłusty', brand: 'Piątnica' }));
    expect((await repo.searchProducts('piers')).map((p) => p.id)).toEqual(['a']);
    expect((await repo.searchProducts('PIĄTNICA twar')).map((p) => p.id)).toEqual(['b']);
    expect(await repo.searchProducts('%')).toEqual([]);
  });
  it('favorites and soft delete', async () => {
    const repo = await setup();
    await repo.upsertProduct(product());
    await repo.setFavorite('p1', true);
    expect((await repo.favoriteProducts()).map((p) => p.id)).toEqual(['p1']);
    await repo.hideProduct('p1');
    expect(await repo.favoriteProducts()).toEqual([]);
    expect(await repo.searchProducts('ryz')).toEqual([]);
  });
  it('finds by barcode preferring user versions', async () => {
    const repo = await setup();
    await repo.upsertProduct(product({ id: 'off:1', source: 'off', status: 'community', barcode: '5449000131805' }));
    await repo.upsertProduct(product({ id: 'u1', source: 'user', barcode: '5449000131805', name: 'Moja cola' }));
    expect((await repo.getProductByBarcode('5449000131805'))!.id).toBe('u1');
  });
});

describe('meals', () => {
  it('saves a meal and adds it to a day as a group', async () => {
    const repo = await setup();
    await repo.upsertProduct(product({ id: 'a' }));
    await repo.upsertProduct(product({ id: 'b', nutrients: { ...emptyNutrients(), kcal: 100 } }));
    await repo.upsertProduct(product({ id: 'c', nutrients: emptyNutrients() }));
    const id = await repo.saveMeal({ name: 'Owsianka', items: [
      { productId: 'a', quantity: 50, servingLabel: null, servingCount: null },
      { productId: 'b', quantity: 200, servingLabel: null, servingCount: null },
      { productId: 'c', quantity: 10, servingLabel: null, servingCount: null },
    ] });
    const meal = (await repo.getMeal(id))!;
    expect(meal.items).toHaveLength(3);
    const res = await repo.addMealToDay(id, '2026-12-11');
    expect(res.added).toBe(2);
    expect(res.skipped).toHaveLength(1);
    const day = await repo.entriesForDay('2026-12-11');
    expect(day.every((e) => e.groupName === 'Owsianka')).toBe(true);
    expect(sumNutrients(day.map(entryNutrients)).values.kcal).toBe(375);
    await repo.deleteMeal(id);
    expect(await repo.listMeals()).toEqual([]);
  });
  it('validates meal input', async () => {
    const repo = await setup();
    await expect(repo.saveMeal({ name: ' ', items: [] })).rejects.toThrow();
  });
});

describe('settings & fast food sync', () => {
  it('stores JSON settings', async () => {
    const repo = await setup();
    await repo.setSetting('goals', { kcal: 2500 });
    expect(await repo.getSetting('goals')).toEqual({ kcal: 2500 });
    expect(await repo.getSetting('nope')).toBeNull();
  });
  it('imports the catalogue, keeps user edits unless officially verified', async () => {
    const repo = await setup();
    const cat = catalog as FastFoodCatalog;
    const r1 = await repo.syncFastFood(cat);
    expect(r1.inserted).toBe(cat.items.length);
    expect((await repo.searchProducts('zinger max'))[0].name).toBe('Zinger Max');
    expect((await repo.searchProducts('kfc zinger')).length).toBeGreaterThan(0);
    // user fills in values for an unverified product
    const zm = (await repo.getProduct('ff:kfc-zinger-max'))!;
    await repo.upsertProduct({ ...zm, userModified: true, status: 'user', nutrients: { ...emptyNutrients(), kcal: 1 } });
    const r2 = await repo.syncFastFood({ ...cat, version: 2 });
    expect(r2.kept).toBe(1);
    expect((await repo.getProduct('ff:kfc-zinger-max'))!.nutrients.kcal).toBe(1);
    // an official update overrides
    const verified = { ...cat, version: 3, items: cat.items.map((i) => i.id === 'kfc-zinger-max'
      ? { ...i, status: 'verified' as const, per_portion: { kcal: 2, protein: 1, carbs: 1, sugars: 0, fat: 1, fiber: 0, salt: 0 }, source_url: 'https://example.com', verified_at: '2026-12-11' } : i) };
    await repo.syncFastFood(verified);
    expect((await repo.getProduct('ff:kfc-zinger-max'))!.status).toBe('verified');
    expect(await repo.getSetting('fastfood.version')).toBe(3);
  });
});

describe('backup', () => {
  it('round-trips all data and rejects foreign files', async () => {
    const a = await setup();
    await a.upsertProduct(product());
    await a.addEntry({ day: '2026-12-11', product: product(), quantity: 150 });
    await a.saveMeal({ name: 'M', items: [{ productId: 'p1', quantity: 10, servingLabel: null, servingCount: null }] });
    await a.setSetting('app.settings', { onboarded: true });
    const file = JSON.parse(JSON.stringify(await a.exportAll()));
    const b = await setup();
    await b.addEntry({ day: '2026-01-01', product: product(), quantity: 1 });
    expect(await b.importAll(file)).toEqual({ entries: 1, products: 1 });
    expect(await b.entriesForDay('2026-01-01')).toEqual([]);
    expect(entryNutrients((await b.entriesForDay('2026-12-11'))[0]).kcal).toBe(525);
    expect((await b.listMeals())[0].items[0].product?.name).toBe('Ryż basmati');
    expect(await b.getSetting('app.settings')).toEqual({ onboarded: true });
    await expect(b.importAll({ foo: 1 })).rejects.toThrow(/kopii/);
    expect(await b.entriesForDay('2026-12-11')).toHaveLength(1); // untouched after a rejected import
  });
});
