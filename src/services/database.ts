/**
 * Opens the on-device SQLite database, runs migrations and seeds the bundled
 * fast food catalogue. All user data lives only on the device.
 */
import * as SQLite from 'expo-sqlite';
import { Repo } from '../db/repo';
import { migrate, type Db } from '../db/schema';
import bundledCatalog from '../../data/fastfood/pl.json';
import bundledGeneric from '../../data/generic/pl.json';
import { type GenericCatalog, validateGeneric } from '../core/generic';
import { validateCatalog, type FastFoodCatalog } from '../core/fastfood/validate';

let repoPromise: Promise<Repo> | null = null;

function wrap(db: SQLite.SQLiteDatabase): Db {
  return {
    execAsync: (sql) => db.execAsync(sql),
    runAsync: (sql, params = []) => db.runAsync(sql, params),
    getAllAsync: (sql, params = []) => db.getAllAsync(sql, params),
    getFirstAsync: (sql, params = []) => db.getFirstAsync(sql, params),
    withTransactionAsync: (task) => db.withTransactionAsync(task),
  };
}

async function init(): Promise<Repo> {
  const sqlite = await SQLite.openDatabaseAsync('kes.db');
  await sqlite.execAsync('PRAGMA journal_mode = WAL;');
  const db = wrap(sqlite);
  await migrate(db);
  const repo = new Repo(db);
  const catalog = bundledCatalog as FastFoodCatalog;
  const installed = await repo.getSetting<number>('fastfood.version');
  if ((installed == null || installed < catalog.version) && validateCatalog(catalog).length === 0) {
    await repo.syncFastFood(catalog);
  }
  const generic = bundledGeneric as GenericCatalog;
  const genericInstalled = await repo.getSetting<number>('generic.version');
  if (generic.items.length && (genericInstalled == null || genericInstalled < generic.version) && validateGeneric(generic).length === 0) {
    await repo.syncGeneric(generic);
  }
  return repo;
}

export function getRepo(): Promise<Repo> {
  if (!repoPromise) {
    repoPromise = init().catch((e) => {
      repoPromise = null;
      throw e;
    });
  }
  return repoPromise;
}

/** Native SQLite writes synchronously to disk; nothing to flush. */
export async function flushDatabase(): Promise<void> {}
