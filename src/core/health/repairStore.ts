import type { RepairSession } from '../types';
import { openHealthDb } from './db';

const STORE = 'repair';
const memory = new Map<string, RepairSession>();

export async function readRepairSession(projectId: string): Promise<RepairSession | null> {
  const cached = memory.get(projectId);
  if (cached) return cached;
  const db = await openHealthDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(projectId);
      request.onsuccess = () => {
        const value = request.result as RepairSession | undefined;
        if (value?.version === 1) memory.set(projectId, value);
        resolve(value?.version === 1 ? value : null);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeRepairSession(session: RepairSession): Promise<void> {
  memory.set(session.projectId, session);
  const db = await openHealthDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(session);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearRepairSession(projectId: string): Promise<void> {
  memory.delete(projectId);
  const db = await openHealthDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).delete(projectId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
