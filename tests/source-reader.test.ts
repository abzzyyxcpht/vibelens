import { describe, expect, it } from 'vitest';
import {
  directFileLinks,
  findSourceLines,
  groupRiskFiles,
  linePage,
  makeFileTree,
  sourceTokens,
} from '../src/components/sourceReader';
import { analyzeSample } from './helpers';

describe('源码阅读与风险队列', () => {
  it('保留同名文件的完整路径并按路径筛选目录', () => {
    const paths = ['ui/view.ts', 'server/view.ts', 'README.md'];
    const all = makeFileTree(paths, '');
    expect(all.folders.map((folder) => folder.path)).toEqual(['server', 'ui']);
    expect(all.folders.map((folder) => folder.files[0])).toEqual(['server/view.ts', 'ui/view.ts']);
    expect(makeFileTree(paths, 'UI/V').folders.map((folder) => folder.path)).toEqual(['ui']);
    expect(makeFileTree(paths, 'missing').files).toEqual([]);
  });

  it('能在呈现窗口以外查找，并正确处理最后一页和不存在的行', () => {
    const lines = Array.from({ length: 250 }, (_, i) => (i === 230 ? 'CacheKey' : ''));
    expect(findSourceLines(lines, 'cachekey')).toEqual([231]);
    expect(findSourceLines(lines, ':250')).toEqual([250]);
    expect(findSourceLines(lines, ':251')).toEqual([]);
    expect(linePage(250, lines.length)).toEqual({ start: 241, end: 250 });
    expect(linePage(-1, 10)).toEqual({ start: 1, end: 10 });
    expect(findSourceLines(['a[1]'], '[1]')).toEqual([1]);
  });

  it('高亮保留所有源码字符，长行回退到原文', () => {
    const text = 'const answer = "example"; // hello';
    const tokens = sourceTokens(text, 'ts');
    expect(tokens.map((token) => token.text).join('')).toBe(text);
    expect(tokens.filter((token) => token.kind).map((token) => token.kind)).toEqual([
      'keyword',
      'string',
      'comment',
    ]);
    const long = 'a'.repeat(5000);
    expect(sourceTokens(long, 'ts')).toEqual([{ text: long, kind: '' }]);
  });

  it('真实引用边保留调用方行号，外部包不会作为本地文件打开', () => {
    const { graph } = analyzeSample('saas-ops-console');
    const edge = graph.edges.find((edge) => edge.to.startsWith('file:'))!;
    const from = edge.from.slice(5);
    const to = edge.to.slice(5);
    expect(directFileLinks(graph, from)).toContainEqual({
      path: to,
      direction: 'dependency',
      line: edge.line,
    });
    expect(directFileLinks(graph, to)).toContainEqual({
      path: from,
      direction: 'importer',
      line: edge.line,
    });
    expect(
      directFileLinks(graph, from).every((link) =>
        graph.nodes.some((n) => n.kind === 'file' && n.path === link.path),
      ),
    ).toBe(true);
  });

  it('按真实文件合组并保留当前筛选、排序和唯一风险标识', () => {
    const findings = analyzeSample('saas-ops-console').audit.findings.filter(
      (f) => f.severity === 'blocker',
    );
    const rows = findings.map((finding) => ({ finding }));
    const groups = groupRiskFiles(rows);
    expect(groups.length).toBeLessThan(rows.length);
    expect(groups.flatMap(([, items]) => items).length).toBe(rows.length);
    for (const [path, items] of groups)
      expect(items).toEqual(rows.filter((item) => item.finding.file === path));
  });
});
import { compareSourceLines } from '../src/components/compareSourceLines';

describe('逐行版本对照', () => {
  it('多处分散的修改保留双侧真实行号，换行符统一后可比较', () => {
    expect(compareSourceLines('a\r\nb\r\nc\r\nd\r\ne', 'a\nx\nc\ny\ne').changes).toEqual([
      { side: 'before', number: 2, text: 'b' },
      { side: 'after', number: 2, text: 'x' },
      { side: 'before', number: 4, text: 'd' },
      { side: 'after', number: 4, text: 'y' },
    ]);
    expect(compareSourceLines('a\r\nb', 'a\nb').changes).toEqual([]);
    expect(compareSourceLines('', 'only').changes).toEqual([{ side: 'after', number: 1, text: 'only' }]);
    expect(compareSourceLines('only', '').changes).toEqual([
      { side: 'before', number: 1, text: 'only' },
    ]);
  });

  it('大差异在受限内存下保留完整变更范围', () => {
    const before = Array.from({ length: 1000 }, (_, i) => 'old' + i).join('\n');
    const after = Array.from({ length: 1000 }, (_, i) => 'new' + i).join('\n');
    const result = compareSourceLines(before, after);
    expect(result.coarse).toBe(true);
    expect(result.changes).toHaveLength(2000);
    expect(result.changes.at(-1)).toEqual({ side: 'after', number: 1000, text: 'new999' });
  });
});
