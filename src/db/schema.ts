/**
 * Minimal database interface — the subset of expo-sqlite's SQLiteDatabase we
 * use. Tests implement it with Node's built-in `node:sqlite`.
 */
export type SqlValue = string | number | null;

export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlValue[]): Promise<unknown>;
  getAllAsync<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/**
 * Ordered migrations. Never edit an existing one — append a new entry.
 * Index + 1 is stored in PRAGMA user_version.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE products (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    brand TEXT,
    barcode TEXT,
    search TEXT NOT NULL,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    unit TEXT NOT NULL CHECK (unit IN ('g','ml','portion')),
    ref_amount REAL NOT NULL CHECK (ref_amount > 0),
    kcal REAL, protein REAL, carbs REAL, sugars REAL, fat REAL, fiber REAL, salt REAL,
    servings TEXT NOT NULL DEFAULT '[]',
    source_url TEXT,
    verified_at TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    user_modified INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    last_used_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_products_barcode ON products(barcode);
  CREATE INDEX idx_products_last_used ON products(last_used_at);

  CREATE TABLE entries (
    id TEXT PRIMARY KEY NOT NULL,
    day TEXT NOT NULL,
    product_id TEXT,
    name TEXT NOT NULL,
    brand TEXT,
    unit TEXT NOT NULL CHECK (unit IN ('g','ml','portion')),
    ref_amount REAL NOT NULL CHECK (ref_amount > 0),
    kcal REAL, protein REAL, carbs REAL, sugars REAL, fat REAL, fiber REAL, salt REAL,
    quantity REAL NOT NULL CHECK (quantity >= 0),
    serving_label TEXT,
    serving_count REAL,
    group_id TEXT,
    group_name TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_entries_day ON entries(day);

  CREATE TABLE meals (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE meal_items (
    id TEXT PRIMARY KEY NOT NULL,
    meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL,
    quantity REAL NOT NULL CHECK (quantity >= 0),
    serving_label TEXT,
    serving_count REAL,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_meal_items_meal ON meal_items(meal_id);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
  // 2: glycemic index (optional, entered by the user; snapshotted on entries).
  `
  ALTER TABLE products ADD COLUMN gi REAL;
  ALTER TABLE entries ADD COLUMN gi REAL;
  `,
];

export async function migrate(db: Db): Promise<number> {
  await db.execAsync('PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
  return version;
}
