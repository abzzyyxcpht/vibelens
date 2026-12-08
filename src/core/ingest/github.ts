import { MAX_FILES, MAX_FILE_BYTES, isAllowedPath, isIgnoredPath, type RawFile } from './fileFilter';

export interface GithubTarget {
  owner: string;
  repo: string;
  ref?: string;
}

export interface GithubProgress {
  phase: 'meta' | 'tree' | 'files';
  done: number;
  total: number;
  message: string;
}

export interface GithubIngestResult {
  label: string;
  ref: string;
  files: RawFile[];
  notes: string[];
}

interface RepoMeta {
  default_branch: string;
  full_name: string;
  private: boolean;
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
  sha: string;
}

interface TreeResponse {
  tree: TreeEntry[];
  truncated?: boolean;
}

const REQUEST_TIMEOUT_MS = 15000;

/** GitHub 官方 HTTPS 端点白名单；任何其他主机（含 localhost / 内网）一律拒绝。 */
const GITHUB_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);
const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_REF_PATTERN = /^[A-Za-z0-9._\/-]{1,255}$/;

export function assertGithubTarget(target: GithubTarget): void {
  if (!GITHUB_OWNER_PATTERN.test(target.owner) || !GITHUB_REPO_PATTERN.test(target.repo)) {
    throw new Error('GitHub 仓库名不合法：只允许字母、数字、点、下划线与短横线');
  }
  if (target.ref !== undefined && !GITHUB_REF_PATTERN.test(target.ref)) {
    throw new Error('GitHub 分支名不合法');
  }
}

/** 所有 GitHub 请求必须经过这里：只允许 https 与官方主机。 */
function safeGithubUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || !GITHUB_HOSTS.has(url.hostname)) {
    throw new Error(`拒绝非 GitHub 端点：${url.hostname}`);
  }
  return url.toString();
}

function withTimeout(signal: AbortSignal | undefined, timeoutMs = REQUEST_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export function parseGithubTarget(input: string): GithubTarget | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
    const [owner, repo] = trimmed.split('/');
    if (!GITHUB_OWNER_PATTERN.test(owner) || !GITHUB_REPO_PATTERN.test(repo)) return null;
    return { owner, repo };
  }

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (url.protocol !== 'https:' || !/(^|\.)github\.com$/i.test(url.hostname)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    let ref: string | undefined;
    if (parts[2] === 'tree' && parts[3]) {
      ref = decodeURIComponent(parts.slice(3).join('/'));
    }
    if (!owner || !repo) return null;
    if (!GITHUB_OWNER_PATTERN.test(owner) || !GITHUB_REPO_PATTERN.test(repo)) return null;
    if (ref !== undefined && !GITHUB_REF_PATTERN.test(ref)) return null;
    return { owner, repo, ref };
  } catch {
    return null;
  }
}

async function githubJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(safeGithubUrl(url), {
    headers: { Accept: 'application/vnd.github+json' },
    signal: withTimeout(signal),
  });
  if (!response.ok) {
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') {
      throw new Error('GitHub API 速率受限（未认证 60 次/小时），请稍后重试或改用本地文件夹接入');
    }
    if (response.status === 404) {
      throw new Error('仓库不存在或为私有仓库；本工具只读取公开仓库');
    }
    throw new Error(`GitHub 请求失败（HTTP ${response.status}）`);
  }
  return (await response.json()) as T;
}

/** 公开 GitHub 仓库直读：tree 接口列文件，raw.githubusercontent 拉源码，全程只读。 */
export async function ingestGithub(
  target: GithubTarget,
  onProgress?: (progress: GithubProgress) => void,
  signal?: AbortSignal,
): Promise<GithubIngestResult> {
  assertGithubTarget(target);
  onProgress?.({ phase: 'meta', done: 0, total: 1, message: '读取仓库元信息' });
  const meta = await githubJson<RepoMeta>(`https://api.github.com/repos/${target.owner}/${target.repo}`, signal);
  if (meta.private) throw new Error('该仓库为私有仓库，本工具只读取公开仓库');
  const ref = target.ref || meta.default_branch;

  onProgress?.({ phase: 'tree', done: 0, total: 1, message: `读取分支 ${ref} 的文件树` });
  const tree = await githubJson<TreeResponse>(
    `https://api.github.com/repos/${target.owner}/${target.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    signal,
  );

  const notes: string[] = [];
  if (tree.truncated) notes.push('GitHub 文件树被截断，仅分析前 10 万条目覆盖的文件');

  const blobs = tree.tree
    .filter((entry) => entry.type === 'blob')
    .filter((entry) => isAllowedPath(entry.path) && !isIgnoredPath(entry.path))
    .filter((entry) => (entry.size ?? 0) <= MAX_FILE_BYTES)
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(0, MAX_FILES);

  if (blobs.length === 0) throw new Error('该仓库没有可分析的源码文件');

  const results: RawFile[] = [];
  let cursor = 0;
  let done = 0;
  let failures = 0;
  let apiFallbackUsed = false;
  // raw.githubusercontent 在部分网络环境不可达；小仓库直接走 Blobs API，避免无效等待。
  let preferApi = blobs.length <= 24;
  onProgress?.({ phase: 'files', done: 0, total: blobs.length, message: '拉取公开源码' });

  const apiHeaders = {
    Accept: 'application/vnd.github.raw',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  const fetchBlob = async (blob: TreeEntry): Promise<string> => {
    const apiUrl = `https://api.github.com/repos/${target.owner}/${target.repo}/git/blobs/${blob.sha}`;
    if (preferApi) {
      const response = await fetch(safeGithubUrl(apiUrl), { headers: apiHeaders, signal: withTimeout(signal) });
      if (!response.ok) throw new Error(`GitHub Blobs API HTTP ${response.status}`);
      return response.text();
    }

    const encodedPath = blob.path.split('/').map(encodeURIComponent).join('/');
    const rawUrl = `https://raw.githubusercontent.com/${target.owner}/${target.repo}/${ref}/${encodedPath}`;
    try {
      const response = await fetch(safeGithubUrl(rawUrl), { signal: withTimeout(signal) });
      if (!response.ok) throw new Error(`raw HTTP ${response.status}`);
      return response.text();
    } catch {
      const response = await fetch(safeGithubUrl(apiUrl), { headers: apiHeaders, signal: withTimeout(signal) });
      if (!response.ok) throw new Error(`GitHub Blobs API HTTP ${response.status}`);
      apiFallbackUsed = true;
      preferApi = true;
      return response.text();
    }
  };

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= blobs.length) return;
      const blob = blobs[index];
      try {
        results.push({ path: blob.path, content: await fetchBlob(blob) });
      } catch {
        failures += 1;
      }
      done += 1;
      onProgress?.({ phase: 'files', done, total: blobs.length, message: '拉取公开源码' });
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, blobs.length) }, () => worker()));

  if (failures > 0 && failures > results.length) {
    throw new Error(
      `GitHub 源码拉取失败过多（成功 ${results.length} / 失败 ${failures}），为避免得到失真的依赖图已中止；请稍后重试或改用仓库 ZIP / 本地文件夹接入`,
    );
  }
  if (apiFallbackUsed) notes.push('raw.githubusercontent 不可达，已切换 GitHub Blobs API 读取');
  if (failures > 0) notes.push(`${failures} 个文件拉取失败，已跳过`);
  if (results.length === 0) throw new Error('所有源码文件拉取失败，请检查网络或仓库权限');
  results.sort((a, b) => a.path.localeCompare(b.path));

  return {
    label: `GitHub · ${meta.full_name}@${ref}`,
    ref,
    files: results,
    notes,
  };
}
