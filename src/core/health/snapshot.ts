import type { HealthDiff, HealthSnapshot } from '../types';

const DB_NAME = 'vibelens-health';
const DB_VERSION = 1;
const STORE = 'snapshots';
const memory = new Map<string, HealthSnapshot>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function readHealthSnapshot(key: string): Promise<HealthSnapshot | null> {
  if (memory.has(key)) return memory.get(key) ?? null;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      request.onsuccess = () => {
        const value = request.result as HealthSnapshot | undefined;
        if (value) memory.set(key, value);
        resolve(value ?? null);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeHealthSnapshot(snapshot: HealthSnapshot): Promise<void> {
  memory.set(snapshot.key, snapshot);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(snapshot);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 单元测试用：清空内存缓存，避免跨用例串味。 */
export function clearHealthMemory(): void {
  memory.clear();
}

export function diffSnapshots(previous: HealthSnapshot, current: HealthSnapshot): HealthDiff {
  const removedPackages = previous.riskyPackages.filter((name) => !current.riskyPackages.includes(name));
  const addedPackages = current.riskyPackages.filter((name) => !previous.riskyPackages.includes(name));
  const readinessDelta = current.readiness - previous.readiness;
  const clearedBlockers = Math.max(0, previous.blockers - current.blockers);
  const newBlockers = Math.max(0, current.blockers - previous.blockers);
  const clearedWarnings = Math.max(0, previous.warnings - current.warnings);
  return {
    previous,
    current,
    readinessDelta,
    clearedBlockers,
    newBlockers,
    clearedWarnings,
    removedPackages,
    addedPackages,
    improved:
      readinessDelta > 0 || clearedBlockers > 0 || removedPackages.length > 0 || clearedWarnings > 0,
  };
}
