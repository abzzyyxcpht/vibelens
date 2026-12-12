import type { HealthDiff, HealthSnapshot } from '../types';
import { incompleteParse } from './parseCoverage';
import { openHealthDb } from './db';

const STORE = 'snapshots';
const HISTORY = 'history';
const HISTORY_LIMIT = 60;
const memory = new Map<string, HealthSnapshot>();
const memoryHistory = new Map<string, HealthSnapshot[]>();
let historyWrites = Promise.resolve();

export async function readHealthSnapshot(key: string): Promise<HealthSnapshot | null> {
  if (memory.has(key)) return memory.get(key) ?? null;
  const db = await openHealthDb();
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
  const db = await openHealthDb();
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
    snapshot.filePaths?.join(',') ?? '',
    snapshot.edgeIds?.join(',') ?? '',
    snapshot.findingIds?.join(',') ?? '',
    snapshot.findingIds?.map(id => snapshot.findingSeverities?.[id] ?? '').join(',') ?? '',
    snapshot.preset,
    JSON.stringify(snapshot.parseCoverage ?? null),
    snapshot.findingFingerprints?.join(',') ?? '',
  ].join('|');
}

async function trimHistory(db: IDBDatabase, identity: string, indexName: 'key' | 'projectId'): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(HISTORY, 'readwrite');
      const index = transaction.objectStore(HISTORY).index(indexName);
      const request = index.openCursor(IDBKeyRange.only(identity), 'prev');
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
export function appendHealthHistory(snapshot: HealthSnapshot): Promise<void> {
  const appended = historyWrites.then(() => appendSnapshot(snapshot));
  historyWrites = appended.catch(() => undefined);
  return appended;
}

async function appendSnapshot(snapshot: HealthSnapshot): Promise<void> {
  const recent = await readHealthHistory(snapshot.key, 1, { projectId: snapshot.projectId, aliases: snapshot.historyAliases });
  if (recent.length > 0 && snapshotSignature(recent[recent.length - 1]) === snapshotSignature(snapshot)) return;
  const keys = ['key:' + snapshot.key];
  if (snapshot.projectId) keys.push('projectId:' + snapshot.projectId);
  for (const key of keys) {
    const current = memoryHistory.get(key) ?? [];
    memoryHistory.set(key, [...current, snapshot].slice(-HISTORY_LIMIT));
  }

  const db = await openHealthDb();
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
  await trimHistory(db, snapshot.projectId ?? snapshot.key, snapshot.projectId ? 'projectId' : 'key');
}

async function readHistoryIdentity(identity: string, indexName: 'key' | 'projectId', limit: number): Promise<HealthSnapshot[]> {
  const safeLimit = Math.max(1, Math.min(HISTORY_LIMIT, Math.round(limit)));
  const cacheKey = indexName + ':' + identity;
  if (memoryHistory.has(cacheKey)) {
    return (memoryHistory.get(cacheKey) ?? []).slice(-safeLimit);
  }
  const db = await openHealthDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(HISTORY, 'readonly');
      const index = transaction.objectStore(HISTORY).index(indexName);
      const request = index.openCursor(IDBKeyRange.only(identity), 'prev');
      const list: HealthSnapshot[] = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || list.length >= HISTORY_LIMIT) {
          const ordered = list.slice().reverse();
          memoryHistory.set(cacheKey, ordered);
          resolve(ordered.slice(-safeLimit));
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

/** 按稳定项目身份与旧 revision 别名合并历史，保持时间升序。 */
export async function readHealthHistory(
  key: string,
  limit = 30,
  options: { projectId?: string; aliases?: string[] } = {},
): Promise<HealthSnapshot[]> {
  const safeLimit = Math.max(1, Math.min(HISTORY_LIMIT, Math.round(limit)));
  const queries = [
    { identity: key, indexName: 'key' as const },
    ...(options.projectId ? [{ identity: options.projectId, indexName: 'projectId' as const }] : []),
    ...(options.aliases ?? []).map((identity) => ({ identity, indexName: 'key' as const })),
  ].filter((item, index, all) => all.findIndex((candidate) => candidate.identity === item.identity && candidate.indexName === item.indexName) === index);
  const groups = await Promise.all(queries.map((item) => readHistoryIdentity(item.identity, item.indexName, safeLimit)));
  const seen = new Set<string>();
  const merged = groups.flat().filter((snapshot) => {
    if (options.projectId && snapshot.projectId && snapshot.projectId !== options.projectId) return false;
    const signature = `${snapshot.capturedAt}|${snapshotSignature(snapshot)}`;
    if (seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
  merged.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  return merged.slice(-safeLimit);
}

export function diffSnapshots(previous: HealthSnapshot, current: HealthSnapshot): HealthDiff {
  const removedPackages = previous.riskyPackages.filter((name) => !current.riskyPackages.includes(name));
  const addedPackages = current.riskyPackages.filter((name) => !previous.riskyPackages.includes(name));
  const readinessDelta = current.readiness - previous.readiness;
  const clearedBlockers = Math.max(0, previous.blockers - current.blockers);
  const newBlockers = Math.max(0, current.blockers - previous.blockers);
  const clearedWarnings = Math.max(0, previous.warnings - current.warnings);
  const detailAvailable = Boolean(
    previous.filePaths && current.filePaths &&
    previous.edgeIds && current.edgeIds &&
    previous.findingIds && current.findingIds,
  );
  const difference = (before: string[] | undefined, after: string[] | undefined) => {
    if (!before || !after) return { added: [], removed: [] };
    const beforeSet = new Set(before);
    const afterSet = new Set(after);
    return {
      added: after.filter((item) => !beforeSet.has(item)).sort(),
      removed: before.filter((item) => !afterSet.has(item)).sort(),
    };
  };
  const files = detailAvailable ? difference(previous.filePaths, current.filePaths) : { added: [], removed: [] };
  const edges = detailAvailable ? difference(previous.edgeIds, current.edgeIds) : { added: [], removed: [] };
  const findings = detailAvailable ? difference(previous.findingIds, current.findingIds) : { added: [], removed: [] };
  const beforeSeverity = previous.findingSeverities;
  const severityChanges = beforeSeverity && current.findingSeverities
    ? Object.entries(current.findingSeverities).sort(([a], [b]) => a.localeCompare(b)).flatMap(([id, after]) =>
      Object.hasOwn(beforeSeverity, id) && beforeSeverity[id] !== after ? [{ id, before: beforeSeverity[id], after }] : [])
    : undefined;
  return {
    previous,
    current,
    readinessDelta,
    clearedBlockers,
    newBlockers,
    clearedWarnings,
    removedPackages,
    addedPackages,
    addedFiles: files.added,
    removedFiles: files.removed,
    addedEdges: edges.added,
    removedEdges: edges.removed,
    resolvedFindingIds: findings.removed,
    newFindingIds: findings.added,
    severityChanges,
    detailAvailable,
    improved:
      !incompleteParse(current.parseCoverage, current.files) && (
        readinessDelta > 0 || clearedBlockers > 0 || removedPackages.length > 0 || clearedWarnings > 0
      ),
  };
}
