/**
 * Repository: the only place that talks SQL. Pure TypeScript over the `Db`
 * interface, so it is fully covered by tests running on node:sqlite.
 */
import { NUTRIENT_KEYS, Nutrients, Reference, Serving, emptyNutrients, isFiniteNumber, scaleNutrients } from '../core/nutrition';
import { normalizeSearch, searchTokens } from '../core/text';
import type { Entry, Meal, MealItem, Product } from '../core/types';
import { newId } from '../core/types';
import type { FastFoodCatalog } from '../core/fastfood/validate';
import { fastFoodKeywords, fastFoodToProduct } from '../core/fastfood/toProduct';
import { type GenericCatalog, genericKeywords, genericToProduct } from '../core/generic';
import type { Db, SqlValue } from './schema';

type Row = Record<string, any>;

const BACKUP_TABLES = ['products', 'meals', 'meal_items', 'entries', 'settings'] as const;
export interface BackupFile {
  app: 'kes';
  format: 1;
  exportedAt: string;
  tables: Record<string, Row[]>;
}

const nutrientCols = NUTRIENT_KEYS.join(', ');

function rowNutrients(r: Row): Nutrients {
  const n = emptyNutrients();
  for (const k of NUTRIENT_KEYS) n[k] = isFiniteNumber(r[k]) ? r[k] : null;
  return n;
}

function parseServings(json: string): Serving[] {
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.filter((s) => s && typeof s.label === 'string' && isFiniteNumber(s.size) && s.size > 0) : [];
  } catch {
    return [];
  }
}

export function rowToProduct(r: Row): Product {
  return {
    id: r.id,
    name: r.name,
    brand: r.brand ?? null,
    barcode: r.barcode ?? null,
    source: r.source,
    status: r.status,
    unit: r.unit,
    refAmount: r.ref_amount,
    nutrients: rowNutrients(r),
    servings: parseServings(r.servings),
    sourceUrl: r.source_url ?? null,
    verifiedAt: r.verified_at ?? null,
    favorite: !!r.favorite,
    userModified: !!r.user_modified,
    lastUsedAt: r.last_used_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    gi: r.gi ?? null,
  };
}

export function rowToEntry(r: Row): Entry {
  return {
    id: r.id,
    day: r.day,
    productId: r.product_id ?? null,
    name: r.name,
    brand: r.brand ?? null,
    unit: r.unit,
    refAmount: r.ref_amount,
    ref: rowNutrients(r),
    quantity: r.quantity,
    servingLabel: r.serving_label ?? null,
    servingCount: r.serving_count ?? null,
    groupId: r.group_id ?? null,
    groupName: r.group_name ?? null,
    createdAt: r.created_at,
    gi: r.gi ?? null,
  };
}

/** Nutrients actually eaten for an entry — always derived, never stored. */
export function entryNutrients(e: Entry): Nutrients {
  return scaleNutrients({ unit: e.unit, amount: e.refAmount, nutrients: e.ref }, e.quantity);
}

export function productReference(p: Product): Reference {
  return { unit: p.unit, amount: p.refAmount, nutrients: p.nutrients };
}

function assertQuantity(q: number) {
  if (!isFiniteNumber(q) || q <= 0 || q > 100_000) throw new Error('Ilość musi być liczbą większą od zera');
}

export interface AddEntryInput {
  day: string;
  product: Product;
  quantity: number;
  servingLabel?: string | null;
  servingCount?: number | null;
  groupId?: string | null;
  groupName?: string | null;
}

export class Repo {
  constructor(private db: Db) {}

  // ---------------------------------------------------------------- products

  async upsertProduct(p: Product): Promise<void> {
    if (!isFiniteNumber(p.refAmount) || p.refAmount <= 0) throw new Error('Nieprawidłowa ilość referencyjna');
    const search = normalizeSearch([p.name, p.brand ?? '', p.barcode ?? ''].join(' '));
    await this.upsertRaw(p, search);
  }

  private async upsertRaw(p: Product, search: string) {
    const n = p.nutrients;
    const params: SqlValue[] = [
      p.id, p.name.trim(), p.brand, p.barcode, search, p.source, p.status, p.unit, p.refAmount,
      n.kcal, n.protein, n.carbs, n.sugars, n.fat, n.fiber, n.salt,
      JSON.stringify(p.servings ?? []), p.sourceUrl, p.verifiedAt,
      p.favorite ? 1 : 0, p.userModified ? 1 : 0, p.lastUsedAt, p.createdAt, p.updatedAt,
      p.gi ?? null, p.gi === undefined ? 0 : 1,
    ];
    await this.db.runAsync(
      `INSERT INTO products (id, name, brand, barcode, search, source, status, unit, ref_amount,
         ${nutrientCols}, servings, source_url, verified_at, favorite, user_modified, last_used_at, created_at, updated_at, gi, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name, brand=excluded.brand, barcode=excluded.barcode, search=excluded.search,
         source=excluded.source, status=excluded.status, unit=excluded.unit, ref_amount=excluded.ref_amount,
         kcal=excluded.kcal, protein=excluded.protein, carbs=excluded.carbs, sugars=excluded.sugars,
         fat=excluded.fat, fiber=excluded.fiber, salt=excluded.salt, servings=excluded.servings,
         source_url=excluded.source_url, verified_at=excluded.verified_at,
         favorite=excluded.favorite, user_modified=excluded.user_modified, updated_at=excluded.updated_at, hidden=0,
         gi=CASE WHEN ? = 1 THEN excluded.gi ELSE products.gi END`,
      params,
    );
  }

  async getProduct(id: string): Promise<Product | null> {
    const r = await this.db.getFirstAsync<Row>('SELECT * FROM products WHERE id = ?', [id]);
    return r ? rowToProduct(r) : null;
  }

  async getProductByBarcode(code: string): Promise<Product | null> {
    // Prefer the user's own / corrected version of a product.
    const r = await this.db.getFirstAsync<Row>(
      `SELECT * FROM products WHERE barcode = ? AND hidden = 0
       ORDER BY CASE source WHEN 'user' THEN 0 WHEN 'ocr' THEN 1 ELSE 2 END, user_modified DESC LIMIT 1`,
      [code],
    );
    return r ? rowToProduct(r) : null;
  }

  async searchProducts(query: string, limit = 40): Promise<Product[]> {
    const tokens = searchTokens(query);
    if (tokens.length === 0) return [];
    const where = tokens.map(() => `search LIKE ? ESCAPE '\\'`).join(' AND ');
    const params: SqlValue[] = tokens.map((t) => `%${t.replace(/[%_\\]/g, (c) => '\\' + c)}%`);
    const starts = `${tokens[0]}%`;
    const rows = await this.db.getAllAsync<Row>(
      `SELECT * FROM products WHERE hidden = 0 AND ${where}
       ORDER BY favorite DESC, (search LIKE ?) DESC, (source = 'generic') DESC, COALESCE(last_used_at, 0) DESC,
                CASE status WHEN 'verified' THEN 0 WHEN 'user' THEN 1 WHEN 'community' THEN 2 ELSE 3 END,
                length(name)
       LIMIT ?`,
      [...params, starts, limit],
    );
    return rows.map(rowToProduct);
  }

  async recentProducts(limit = 15): Promise<Product[]> {
    const rows = await this.db.getAllAsync<Row>(
      'SELECT * FROM products WHERE hidden = 0 AND last_used_at IS NOT NULL ORDER BY last_used_at DESC LIMIT ?',
      [limit],
    );
    return rows.map(rowToProduct);
  }

  async favoriteProducts(): Promise<Product[]> {
    const rows = await this.db.getAllAsync<Row>('SELECT * FROM products WHERE hidden = 0 AND favorite = 1 ORDER BY name COLLATE NOCASE');
    return rows.map(rowToProduct);
  }

  async ownProducts(): Promise<Product[]> {
    const rows = await this.db.getAllAsync<Row>(
      "SELECT * FROM products WHERE hidden = 0 AND (source IN ('user','ocr') OR user_modified = 1) ORDER BY name COLLATE NOCASE",
    );
    return rows.map(rowToProduct);
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.db.runAsync('UPDATE products SET favorite = ? WHERE id = ?', [favorite ? 1 : 0, id]);
  }

  /** Soft delete — historic entries keep their own snapshot anyway. */
  async hideProduct(id: string): Promise<void> {
    await this.db.runAsync('UPDATE products SET hidden = 1, favorite = 0 WHERE id = ?', [id]);
  }

  // ----------------------------------------------------------------- entries

  async addEntry(input: AddEntryInput): Promise<Entry> {
    assertQuantity(input.quantity);
    const p = input.product;
    if (!isFiniteNumber(p.nutrients.kcal)) throw new Error('Produkt nie ma wartości energetycznej — uzupełnij dane');
    const now = Date.now();
    const e: Entry = {
      id: newId('e'),
      day: input.day,
      productId: p.id,
      name: p.name,
      brand: p.brand,
      unit: p.unit,
      refAmount: p.refAmount,
      ref: { ...p.nutrients },
      quantity: input.quantity,
      servingLabel: input.servingLabel ?? null,
      servingCount: input.servingCount ?? null,
      groupId: input.groupId ?? null,
      groupName: input.groupName ?? null,
      createdAt: now,
      gi: p.gi ?? null,
    };
    await this.insertEntry(e);
    await this.db.runAsync('UPDATE products SET last_used_at = ? WHERE id = ?', [now, p.id]);
    return e;
  }

  private async insertEntry(e: Entry) {
    const n = e.ref;
    await this.db.runAsync(
      `INSERT INTO entries (id, day, product_id, name, brand, unit, ref_amount, ${nutrientCols},
         quantity, serving_label, serving_count, group_id, group_name, created_at, gi)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [e.id, e.day, e.productId, e.name, e.brand, e.unit, e.refAmount, n.kcal, n.protein, n.carbs, n.sugars, n.fat, n.fiber, n.salt,
        e.quantity, e.servingLabel, e.servingCount, e.groupId, e.groupName, e.createdAt, e.gi ?? null],
    );
  }

  async getEntry(id: string): Promise<Entry | null> {
    const r = await this.db.getFirstAsync<Row>('SELECT * FROM entries WHERE id = ?', [id]);
    return r ? rowToEntry(r) : null;
  }

  /** Only the quantity changes; reference values stay as snapshotted. */
  async updateEntryQuantity(id: string, quantity: number, servingLabel: string | null = null, servingCount: number | null = null): Promise<void> {
    assertQuantity(quantity);
    await this.db.runAsync('UPDATE entries SET quantity = ?, serving_label = ?, serving_count = ? WHERE id = ?', [quantity, servingLabel, servingCount, id]);
  }

  async deleteEntry(id: string): Promise<void> {
    await this.db.runAsync('DELETE FROM entries WHERE id = ?', [id]);
  }

  async deleteGroup(groupId: string): Promise<void> {
    await this.db.runAsync('DELETE FROM entries WHERE group_id = ?', [groupId]);
  }

  async entriesForDay(day: string): Promise<Entry[]> {
    const rows = await this.db.getAllAsync<Row>('SELECT * FROM entries WHERE day = ? ORDER BY created_at, id', [day]);
    return rows.map(rowToEntry);
  }

  async daysWithEntries(from: string, to: string): Promise<Set<string>> {
    const rows = await this.db.getAllAsync<{ day: string }>('SELECT DISTINCT day FROM entries WHERE day BETWEEN ? AND ?', [from, to]);
    return new Set(rows.map((r) => r.day));
  }

  /** Copies entries (with their snapshot values) to another day. Groups keep together. */
  async copyEntries(ids: string[], toDay: string): Promise<number> {
    if (ids.length === 0) return 0;
    const rows = await this.db.getAllAsync<Row>(`SELECT * FROM entries WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at, id`, ids);
    const groupMap = new Map<string, string>();
    let t = Date.now();
    await this.db.withTransactionAsync(async () => {
      for (const r of rows) {
        const e = rowToEntry(r);
        const gid = e.groupId ? groupMap.get(e.groupId) ?? groupMap.set(e.groupId, newId('g')).get(e.groupId)! : null;
        await this.insertEntry({ ...e, id: newId('e'), day: toDay, groupId: gid, createdAt: t++ });
      }
    });
    return rows.length;
  }

  async copyDay(fromDay: string, toDay: string): Promise<number> {
    const entries = await this.entriesForDay(fromDay);
    return this.copyEntries(entries.map((e) => e.id), toDay);
  }

  // ------------------------------------------------------------------- meals

  async listMeals(): Promise<Meal[]> {
    const meals = await this.db.getAllAsync<Row>('SELECT * FROM meals ORDER BY name COLLATE NOCASE');
    const out: Meal[] = [];
    for (const m of meals) out.push((await this.getMeal(m.id))!);
    return out;
  }

  async getMeal(id: string): Promise<Meal | null> {
    const m = await this.db.getFirstAsync<Row>('SELECT * FROM meals WHERE id = ?', [id]);
    if (!m) return null;
    const items = await this.db.getAllAsync<Row>(
      `SELECT mi.id AS mi_id, mi.product_id AS mi_product_id, mi.quantity AS mi_quantity, mi.serving_label AS mi_serving_label,
              mi.serving_count AS mi_serving_count, p.*
       FROM meal_items mi LEFT JOIN products p ON p.id = mi.product_id WHERE mi.meal_id = ? ORDER BY mi.sort`,
      [id],
    );
    return {
      id: m.id,
      name: m.name,
      createdAt: m.created_at,
      items: items.map<MealItem>((r) => ({
        id: r.mi_id,
        productId: r.mi_product_id,
        quantity: r.mi_quantity,
        servingLabel: r.mi_serving_label ?? null,
        servingCount: r.mi_serving_count ?? null,
        product: r.id ? rowToProduct(r) : null,
      })),
    };
  }

  async saveMeal(meal: { id?: string; name: string; items: Omit<MealItem, 'id' | 'product'>[] }): Promise<string> {
    const name = meal.name.trim();
    if (!name) throw new Error('Podaj nazwę posiłku');
    if (meal.items.length === 0) throw new Error('Dodaj co najmniej jeden produkt');
    meal.items.forEach((i) => assertQuantity(i.quantity));
    const id = meal.id ?? newId('m');
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        'INSERT INTO meals (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
        [id, name, Date.now()],
      );
      await this.db.runAsync('DELETE FROM meal_items WHERE meal_id = ?', [id]);
      let sort = 0;
      for (const it of meal.items) {
        await this.db.runAsync(
          'INSERT INTO meal_items (id, meal_id, product_id, quantity, serving_label, serving_count, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [newId('i'), id, it.productId, it.quantity, it.servingLabel, it.servingCount, sort++],
        );
      }
    });
    return id;
  }

  async deleteMeal(id: string): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM meal_items WHERE meal_id = ?', [id]);
      await this.db.runAsync('DELETE FROM meals WHERE id = ?', [id]);
    });
  }

  /** Adds all meal items to a day as one group. Items without data are skipped and reported. */
  async addMealToDay(mealId: string, day: string): Promise<{ added: number; skipped: string[] }> {
    const meal = await this.getMeal(mealId);
    if (!meal) throw new Error('Posiłek nie istnieje');
    const groupId = newId('g');
    let added = 0;
    const skipped: string[] = [];
    for (const it of meal.items) {
      if (!it.product || !isFiniteNumber(it.product.nutrients.kcal)) {
        skipped.push(it.product?.name ?? 'usunięty produkt');
        continue;
      }
      await this.addEntry({ day, product: it.product, quantity: it.quantity, servingLabel: it.servingLabel, servingCount: it.servingCount, groupId, groupName: meal.name });
      added++;
    }
    return { added, skipped };
  }

  // ---------------------------------------------------------------- settings

  async getSetting<T>(key: string): Promise<T | null> {
    const r = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    if (!r) return null;
    try {
      return JSON.parse(r.value) as T;
    } catch {
      return null;
    }
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    await this.db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
  }

  // ------------------------------------------------------------------ backup

  /** Full export of user data (all tables) as plain JSON. */
  async exportAll(): Promise<BackupFile> {
    const tables: BackupFile['tables'] = {};
    for (const t of BACKUP_TABLES) tables[t] = await this.db.getAllAsync<Row>(`SELECT * FROM ${t}`);
    return { app: 'kes', format: 1, exportedAt: new Date().toISOString(), tables };
  }

  /** Replaces all data with a backup. Validated before anything is deleted. */
  async importAll(data: unknown): Promise<{ entries: number; products: number }> {
    const b = data as BackupFile;
    if (!b || b.app !== 'kes' || b.format !== 1 || typeof b.tables !== 'object') throw new Error('To nie jest plik kopii zapasowej aplikacji Kęs');
    for (const t of BACKUP_TABLES) if (!Array.isArray(b.tables[t])) throw new Error(`Uszkodzona kopia: brak tabeli ${t}`);
    await this.db.withTransactionAsync(async () => {
      for (const t of [...BACKUP_TABLES].reverse()) await this.db.runAsync(`DELETE FROM ${t}`);
      for (const t of BACKUP_TABLES) {
        for (const row of b.tables[t] ?? []) {
          const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
          if (!cols.length) continue;
          await this.db.runAsync(
            `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
            cols.map((c) => (row[c] === undefined ? null : (row[c] as SqlValue))),
          );
        }
      }
    });
    return { entries: b.tables.entries?.length ?? 0, products: b.tables.products?.length ?? 0 };
  }

  // ---------------------------------------------------------------- fast food

  /**
   * Imports/updates the fast food catalogue. Products edited by the user are
   * kept unless the new catalogue item is officially verified. Returns counts.
   */
  /** Basic foods (USDA); entries the user edited are kept. */
  async syncGeneric(catalog: GenericCatalog): Promise<number> {
    let n = 0;
    await this.db.withTransactionAsync(async () => {
      for (const it of catalog.items) {
        const id = `gen:${it.id}`;
        const existing = await this.getProduct(id);
        if (existing?.userModified) continue;
        const next = genericToProduct(it, catalog);
        if (existing) {
          next.favorite = existing.favorite;
          next.lastUsedAt = existing.lastUsedAt;
          next.createdAt = existing.createdAt;
        }
        await this.upsertRaw(next, normalizeSearch(genericKeywords(it)));
        if (existing?.lastUsedAt) await this.db.runAsync('UPDATE products SET last_used_at = ? WHERE id = ?', [existing.lastUsedAt, id]);
        n++;
      }
    });
    await this.setSetting('generic.version', catalog.version);
    return n;
  }

  async syncFastFood(catalog: FastFoodCatalog): Promise<{ inserted: number; updated: number; kept: number }> {
    const current = await this.getSetting<number>('fastfood.version');
    let inserted = 0, updated = 0, kept = 0;
    await this.db.withTransactionAsync(async () => {
      for (const it of catalog.items) {
        const id = `ff:${it.id}`;
        const existing = await this.getProduct(id);
        const next = fastFoodToProduct(it);
        if (existing) {
          if (existing.userModified && next.status !== 'verified') {
            kept++;
            continue;
          }
          next.favorite = existing.favorite;
          next.lastUsedAt = existing.lastUsedAt;
          next.createdAt = existing.createdAt;
          updated++;
        } else inserted++;
        await this.upsertRaw(next, normalizeSearch(fastFoodKeywords(it)));
        if (existing?.lastUsedAt) await this.db.runAsync('UPDATE products SET last_used_at = ? WHERE id = ?', [existing.lastUsedAt, id]);
      }
    });
    if (current == null || catalog.version >= current) {
      await this.setSetting('fastfood.version', catalog.version);
      await this.setSetting('fastfood.updated_at', catalog.updated_at);
    }
    return { inserted, updated, kept };
  }
}
