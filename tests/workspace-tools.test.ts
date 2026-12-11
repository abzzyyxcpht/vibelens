import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { searchCommands } from '../src/core/palette/search';
import { bookmarkRepoTarget, decodeWorkspaceHistory } from '../src/state/workspaceHistory';

describe('workspace search and resumption', () => {
  it('matches a path and a fuzzy basename together within the requested group', () => {
    const items = [
      { label: 'InvoiceSync.ts', keywords: 'src/billing/InvoiceSync.ts', group: '文件' },
      { label: 'InvoiceSync.ts', keywords: 'src/billing/InvoiceSync.ts', group: '模块' },
      { label: 'index.ts', keywords: 'src/billing/index.ts', group: '文件' },
    ];
    expect(searchCommands(items, 'invsync billing', '文件')).toEqual([items[0]]);
    expect(searchCommands(items, '无结果', '')).toEqual([]);
    expect(searchCommands(items, 'index.ts', '')[0]).toEqual(items[2]);
  });
  it('limits history to six validated project bookmarks and tolerates corrupt local storage', () => {
    const row = {
      projectId: 'sample:x',
      label: 'demo',
      kind: 'sample',
      view: 'risks',
      category: 'all',
      severity: 'blocker',
      path: null,
      finding: null,
    };
    expect(decodeWorkspaceHistory('bad JSON')).toEqual([]);
    expect(decodeWorkspaceHistory(JSON.stringify([{ ...row, view: 'invalid' }, row]))).toEqual([row]);
    expect(decodeWorkspaceHistory(JSON.stringify(Array(7).fill(row)))).toHaveLength(6);
    const [bookmark] = decodeWorkspaceHistory(
      JSON.stringify([
        { ...row, kind: 'github', repo: 'team/tool', projectId: 'github:team/tool@feature/a' },
      ]),
    );
    expect(bookmarkRepoTarget(bookmark)).toBe('https://github.com/team/tool/tree/feature%2Fa');
  });
});

describe('visual guard palette', () => {
  it('keeps light and dark reference values in sync with the actual theme definitions', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    const doc = readFileSync('.trae/rules/visual-guard.md', 'utf8');
    const [light, dark] = css.split("[data-theme='darkroom']");
    const rows = [...doc.matchAll(/^\| `(--[\w-]+)` \| `(#[\da-f]{6})` \| `(#[\da-f]{6})` \|/gim)];
    expect(rows.length).toBeGreaterThanOrEqual(18);
    for (const [, token, day, night] of rows) {
      const pattern = new RegExp(token + ':\\s*(#[0-9a-f]{6});', 'i');
      expect(light.match(pattern)?.[1].toLowerCase(), token).toBe(day.toLowerCase());
      expect(dark.match(pattern)?.[1].toLowerCase(), token).toBe(night.toLowerCase());
    }
  });
});
