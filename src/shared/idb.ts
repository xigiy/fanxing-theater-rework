/** 极简 IndexedDB 封装：kv / assets / blobs 三个对象仓库 */

const DB_NAME = 'stage-cue-db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_ASSETS = 'assets';
const STORE_BLOBS = 'blobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_ASSETS)) db.createObjectStore(STORE_ASSETS);
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDB().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let request: IDBRequest<T> | void;
        try {
          request = fn(s);
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = () => resolve(request ? request.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const idb = {
  get<T>(key: string): Promise<T | undefined> {
    return tx<T>(STORE_KV, 'readonly', (s) => s.get(key));
  },
  set(key: string, value: unknown): Promise<unknown> {
    return tx(STORE_KV, 'readwrite', (s) => s.put(value, key)) as Promise<unknown>;
  },
  del(key: string): Promise<unknown> {
    return tx(STORE_KV, 'readwrite', (s) => s.delete(key)) as Promise<unknown>;
  },
  async allKeys(): Promise<string[]> {
    const keys = await tx<IDBValidKey[]>(STORE_KV, 'readonly', (s) => s.getAllKeys());
    return (keys ?? []).map(String);
  },

  getAsset(key: string): Promise<AssetMeta | undefined> {
    return tx<AssetMeta>(STORE_ASSETS, 'readonly', (s) => s.get(key));
  },
  putAsset(meta: AssetMeta): Promise<unknown> {
    return tx(STORE_ASSETS, 'readwrite', (s) => s.put(meta, meta.key)) as Promise<unknown>;
  },
  delAsset(key: string): Promise<unknown> {
    return tx(STORE_ASSETS, 'readwrite', (s) => s.delete(key)) as Promise<unknown>;
  },
  async allAssets(): Promise<AssetMeta[]> {
    const list = await tx<AssetMeta[]>(STORE_ASSETS, 'readonly', (s) => s.getAll());
    return list ?? [];
  },
  async clearAssets(): Promise<void> {
    await tx(STORE_ASSETS, 'readwrite', (s) => s.clear());
    await tx(STORE_BLOBS, 'readwrite', (s) => s.clear());
  },

  getBlob(key: string): Promise<Blob | undefined> {
    return tx<Blob>(STORE_BLOBS, 'readonly', (s) => s.get(key));
  },
  putBlob(key: string, blob: Blob): Promise<unknown> {
    return tx(STORE_BLOBS, 'readwrite', (s) => s.put(blob, key)) as Promise<unknown>;
  },
  delBlob(key: string): Promise<unknown> {
    return tx(STORE_BLOBS, 'readwrite', (s) => s.delete(key)) as Promise<unknown>;
  },

  async estimate(): Promise<{ usage: number; quota: number }> {
    if (!navigator.storage?.estimate) return { usage: 0, quota: 0 };
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  },
  async persist(): Promise<boolean> {
    try {
      return (await navigator.storage?.persist?.()) ?? false;
    } catch {
      return false;
    }
  },
};

export const KV_KEYS = {
  show: 'show',
  settings: 'settings',
  lastImport: 'last-import',
  playback: 'playback-position',
} as const;

import type { AssetMeta } from './types';
