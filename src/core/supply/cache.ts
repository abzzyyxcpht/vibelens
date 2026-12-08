import type { PackageEvidence, PackageQuery } from '../types';

export const SUPPLY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DB_NAME = 'vibelens-supply';
const STORE = 'evidence';
const DB_VERSION = 1;

interface CacheRecord {
  key: string;
  storedAt: number;
  evidence: PackageEvidence;
}

const memory = new Map<string, CacheRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

export function supplyCacheKey(query: PackageQuery): string {
  return `supply:${query.ecosystem}:${query.name.toLowerCase()}@${query.version ?? 'latest'}`;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function readSupplyCache(query: PackageQuery): Promise<PackageEvidence | null> {
  const key = supplyCacheKey(query);
  const record = memory.get(key);
  if (record && Date.now() - record.storedAt <= SUPPLY_CACHE_TTL_MS) return record.evidence;

  const database = await openDatabase();
  if (!database) return null;
  try {
    const value = await new Promise<CacheRecord | undefined>((resolve) => {
      const transaction = database.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result as CacheRecord | undefined);
      request.onerror = () => resolve(undefined);
    });
    if (!value) return null;
    if (Date.now() - value.storedAt > SUPPLY_CACHE_TTL_MS) return null;
    memory.set(key, value);
    return value.evidence;
  } catch {
    return null;
  }
}

export async function writeSupplyCache(query: PackageQuery, evidence: PackageEvidence): Promise<void> {
  const key = supplyCacheKey(query);
  const record: CacheRecord = { key, storedAt: Date.now(), evidence };
  memory.set(key, record);
  const database = await openDatabase();
  if (!database) return;
  try {
    await new Promise<void>((resolve) => {
      const transaction = database.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } catch {
    /* IndexedDB 不可用时只保留内存缓存 */
  }
}

export function clearMemoryCache(): void {
  memory.clear();
}
