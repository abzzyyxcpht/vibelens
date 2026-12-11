const DB_NAME = 'vibelens-health';
const DB_VERSION = 3;
let dbPromise: Promise<IDBDatabase | null> | null = null;

export function openHealthDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  dbPromise = new Promise((resolve) => {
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
        if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('history')) {
          db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
        }
        const history = request.transaction!.objectStore('history');
        if (!history.indexNames.contains('key')) history.createIndex('key', 'key', { unique: false });
        if (!history.indexNames.contains('projectId')) history.createIndex('projectId', 'projectId', { unique: false });
        if (!db.objectStoreNames.contains('repair')) db.createObjectStore('repair', { keyPath: 'projectId' });
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
  return dbPromise;
}
