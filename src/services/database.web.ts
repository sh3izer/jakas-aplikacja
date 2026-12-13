/**
 * Web / PWA database. SQLite compiled to WebAssembly (sql.js) runs the same
 * migrations and repository as the iOS app. The whole database file is
 * persisted to IndexedDB after every write (debounced) and when the page is
 * hidden, so data survives reloads and works fully offline.
 */
import { Repo } from '../db/repo';
import { migrate, type Db, type SqlValue } from '../db/schema';
import bundledCatalog from '../../data/fastfood/pl.json';
import bundledGeneric from '../../data/generic/pl.json';
import { type GenericCatalog, validateGeneric } from '../core/generic';
import { validateCatalog, type FastFoodCatalog } from '../core/fastfood/validate';
import { assetUrl } from './webBase';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- browser build of sql.js has no typed ESM entry
const initSqlJs = require('sql.js/dist/sql-wasm-browser.js');

const IDB_NAME = 'kes';
const IDB_STORE = 'db';
const IDB_KEY = 'main';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBytes(): Promise<Uint8Array | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
    req.onsuccess = () => resolve(req.result ? new Uint8Array(req.result) : null);
    req.onerror = () => reject(req.error);
  });
}

async function saveBytes(bytes: Uint8Array): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

let repoPromise: Promise<Repo> | null = null;
let flushNow: (() => Promise<void>) | null = null;

/** Writes pending changes to IndexedDB and resolves once they are stored. */
export async function flushDatabase(): Promise<void> {
  if (repoPromise) await repoPromise;
  await flushNow?.();
}

async function init(): Promise<Repo> {
  const SQL = await initSqlJs({ locateFile: (file: string) => assetUrl(`sqljs/${file}`) });
  let stored: Uint8Array | null = null;
  try {
    stored = await loadBytes();
  } catch {
    stored = null;
  }
  const sdb = stored ? new SQL.Database(stored) : new SQL.Database();
  // Ask the browser not to evict our data (installed PWAs are exempt on iOS anyway).
  (navigator as any)?.storage?.persist?.().catch?.(() => {});

  let depth = 0;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (!dirty) return;
    if (depth > 0) return schedule();
    dirty = false;
    saveBytes(sdb.export()).catch((e) => {
      dirty = true;
      console.warn('Nie udało się zapisać bazy', e);
    });
  };
  const schedule = () => {
    dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 250);
  };
  flushNow = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    dirty = false;
    await saveBytes(sdb.export());
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
    window.addEventListener('pagehide', flush);
  }

  const all = (sql: string, params: SqlValue[] = []) => {
    const stmt = sdb.prepare(sql);
    try {
      stmt.bind(params);
      const rows: Record<string, unknown>[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  };
  const isRead = (sql: string) => /^\s*(select|pragma\s+user_version\s*$)/i.test(sql);

  const db: Db = {
    execAsync: async (sql) => {
      sdb.exec(sql);
      schedule();
    },
    runAsync: async (sql, params = []) => {
      sdb.run(sql, params);
      schedule();
    },
    getAllAsync: async <T,>(sql: string, params: SqlValue[] = []) => {
      const r = all(sql, params) as T[];
      if (!isRead(sql)) schedule();
      return r;
    },
    getFirstAsync: async <T,>(sql: string, params: SqlValue[] = []) => (all(sql, params)[0] ?? null) as T | null,
    withTransactionAsync: async (task) => {
      if (depth > 0) {
        depth++;
        try {
          return await task();
        } finally {
          depth--;
        }
      }
      depth++;
      sdb.exec('BEGIN');
      try {
        await task();
        sdb.exec('COMMIT');
      } catch (e) {
        sdb.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
        schedule();
      }
    },
  };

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
