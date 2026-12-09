import type { HealthDiff, HealthSnapshot } from '../types';

const DB_NAME = 'vibelens-health';
const DB_VERSION = 2;
const STORE = 'snapshots';
const HISTORY = 'history';
const HISTORY_LIMIT = 60;
const memory = new Map<string, HealthSnapshot>();
const memoryHistory = new Map<string, HealthSnapshot[]>();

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
        if (!db.objectStoreNames.contains(HISTORY)) {
          const history = db.createObjectStore(HISTORY, { keyPath: 'id', autoIncrement: true });
          history.createIndex('key', 'key', { unique: false });
        }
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
  memoryHistory.clear();
}

function snapshotSignature(snapshot: HealthSnapshot): string {
  const d = snapshot.dimensions;
  return [
    snapshot.readiness,
    snapshot.blockers,
    snapshot.warnings,
    snapshot.missing,
    snapshot.findings,
    snapshot.files,
    snapshot.loc,
    snapshot.cycles,
    snapshot.unresolved,
    snapshot.packages,
    snapshot.riskyPackages.join(','),
    snapshot.supplyBlockers,
    snapshot.supplyDegraded ? 1 : 0,
    d.security,
    d.supply,
    d.deploy,
    d.architecture,
    d.visual,
  ].join('|');
}

async function trimHistory(db: IDBDatabase, key: string): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(HISTORY, 'readwrite');
      const index = transaction.objectStore(HISTORY).index('key');
      const request = index.openCursor(IDBKeyRange.only(key), 'prev');
      let seen = 0;
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        seen += 1;
        if (seen > HISTORY_LIMIT) cursor.delete();
        cursor.continue();
      };
      request.onerror = () => resolve();
      transaction.oncomplete = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 追加一条真实扫描历史；同状态快照去重，单项目最多保留 60 条。 */
export async function appendHealthHistory(snapshot: HealthSnapshot): Promise<void> {
  if (memoryHistory.has(snapshot.key)) {
    const current = memoryHistory.get(snapshot.key) ?? [];
    const last = current[current.length - 1];
    if (last && snapshotSignature(last) === snapshotSignature(snapshot)) return;
  } else {
    const last = await readHealthHistory(snapshot.key, 1);
    if (last.length > 0 && snapshotSignature(last[0]) === snapshotSignature(snapshot)) return;
  }

  const current = memoryHistory.get(snapshot.key) ?? [];
  current.push(snapshot);
  if (current.length > HISTORY_LIMIT) current.splice(0, current.length - HISTORY_LIMIT);
  memoryHistory.set(snapshot.key, current);

  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(HISTORY, 'readwrite');
      transaction.objectStore(HISTORY).add(snapshot);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  await trimHistory(db, snapshot.key);
}

/** 按项目读取历史快照，时间升序；limit 取最近 N 条。 */
export async function readHealthHistory(key: string, limit = 30): Promise<HealthSnapshot[]> {
  const safeLimit = Math.max(1, Math.min(HISTORY_LIMIT, Math.round(limit)));
  if (memoryHistory.has(key)) {
    return (memoryHistory.get(key) ?? []).slice(-safeLimit);
  }
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(HISTORY, 'readonly');
      const index = transaction.objectStore(HISTORY).index('key');
      const request = index.openCursor(IDBKeyRange.only(key), 'prev');
      const list: HealthSnapshot[] = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || list.length >= safeLimit) {
          const ordered = list.slice().reverse();
          memoryHistory.set(key, ordered);
          resolve(ordered);
          return;
        }
        list.push(cursor.value as HealthSnapshot);
        cursor.continue();
      };
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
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
