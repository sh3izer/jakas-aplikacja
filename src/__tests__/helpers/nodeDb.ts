/** Adapter: Node's built-in sqlite -> the app's Db interface (tests only). */
import type { Db, SqlValue } from '../../db/schema';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- node:sqlite is loaded lazily by jest
const { DatabaseSync } = require('node:sqlite');

export function createTestDb(): Db {
  const db = new DatabaseSync(':memory:');
  let depth = 0;
  return {
    async execAsync(sql: string) {
      db.exec(sql);
    },
    async runAsync(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).run(...params);
    },
    async getAllAsync<T>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[] = []) {
      return (db.prepare(sql).get(...params) ?? null) as T | null;
    },
    async withTransactionAsync(task: () => Promise<void>) {
      if (depth > 0) return task();
      depth++;
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
}
