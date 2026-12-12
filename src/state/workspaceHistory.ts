import type { FindingCategory, Severity, SourceKind } from '../core/types';
export type WorkspaceView = 'overview' | 'architecture' | 'risks' | 'repair' | 'timeline' | 'launch';

interface Position {
  view: WorkspaceView;
  path: string | null;
  finding: string | null;
  severity: Severity | 'all';
  category: FindingCategory | 'all';
}

export interface WorkspaceBookmark extends Position {
  projectId: string;
  label: string;
  kind: SourceKind;
  sampleId?: string;
  repo?: string;
}

const KEY = 'vibelens.workspaceHistory.v1';
const VIEWS = ['overview', 'architecture', 'risks', 'repair', 'timeline', 'launch'];
const CATEGORIES = [
  'all',
  'secret',
  'permission',
  'xss',
  'deploy',
  'hollow',
  'visual',
  'dependency',
  'logic',
];

export function decodeWorkspaceHistory(raw: string | null): WorkspaceBookmark[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return value
      .filter(
        (entry) =>
          entry &&
          typeof entry.projectId === 'string' &&
          typeof entry.label === 'string' &&
          ['folder', 'github', 'zip', 'sample', 'snippet'].includes(entry.kind) &&
          VIEWS.includes(entry.view) &&
          ['all', 'blocker', 'warning', 'missing'].includes(entry.severity) &&
          CATEGORIES.includes(entry.category) &&
          (entry.path === null || typeof entry.path === 'string') &&
          (entry.finding === null || typeof entry.finding === 'string') &&
          (entry.sampleId === undefined || typeof entry.sampleId === 'string') &&
          (entry.repo === undefined || typeof entry.repo === 'string'),
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function recentWorkspaces(): WorkspaceBookmark[] {
  try {
    return decodeWorkspaceHistory(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}
export function rememberWorkspace(bookmark: WorkspaceBookmark): void {
  try {
    const items = [bookmark, ...recentWorkspaces().filter((entry) => entry.projectId !== bookmark.projectId)];
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, 6)));
  } catch {
    /* Private mode or a full storage quota still permits an in-memory session. */
  }
}
export function forgetWorkspaces(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* No persistent storage. */
  }
}

export function bookmarkRepoTarget(item: WorkspaceBookmark): string | null {
  if (item.kind !== 'github' || !item.repo) return null;
  const prefix = 'github:' + item.repo + '@';
  const ref = item.projectId.startsWith(prefix) ? item.projectId.slice(prefix.length) : '';
  return ref ? 'https://github.com/' + item.repo + '/tree/' + encodeURIComponent(ref) : item.repo;
}
