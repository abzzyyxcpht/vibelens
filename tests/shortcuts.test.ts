import { describe, expect, it } from 'vitest';
import {
  chordPrefix,
  eventTokens,
  formatKeyToken,
  keyChips,
  parseKeys,
  resolveShortcut,
  SHORTCUTS,
} from '../src/core/shortcuts';

const IN_PROJECT = { project: true, view: 'overview', landing: false };
const ON_LANDING = { project: false, view: 'overview', landing: true };

function keys(key: string, modifiers: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) {
  return eventTokens({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers });
}

describe('快捷键注册表', () => {
  it('每条快捷键的 id 唯一，键位可解析', () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const shortcut of SHORTCUTS) {
      expect(parseKeys(shortcut.keys).length, shortcut.id).toBeGreaterThan(0);
    }
  });

  it('Ctrl 与 ⌘ 等价：Windows 按 Ctrl+K，macOS 按 ⌘+K', () => {
    expect(keys('k', { ctrlKey: true })).toEqual(['ctrl', 'k']);
    expect(keys('k', { metaKey: true })).toEqual(['meta', 'k']);
    expect(resolveShortcut(SHORTCUTS, ['meta', 'k'], null, IN_PROJECT)).toMatchObject({
      type: 'run',
      shortcut: { id: 'palette' },
    });
  });

  it('单独按下修饰键不产生按键', () => {
    expect(keys('Shift', { shiftKey: true })).toEqual([]);
    expect(keys('Control', { ctrlKey: true })).toEqual([]);
  });
});

describe('两步和弦', () => {
  // 回归：按下 G 时曾把等待态绑定到注册表里的第一条和弦，导致 G A / G R 永远不命中。
  it('G 之后接任意一个目的地键都能命中对应的和弦', () => {
    const expected: Record<string, string> = {
      o: 'go-overview',
      a: 'go-architecture',
      r: 'go-risks',
      p: 'go-repair',
      t: 'go-timeline',
      l: 'go-launch',
    };
    const first = resolveShortcut(SHORTCUTS, ['g'], null, IN_PROJECT);
    expect(first.type).toBe('chord');
    const prefix = first.type === 'chord' ? chordPrefix(first.shortcut.keys) : null;
    expect(prefix).toBe('g');
    for (const [second, id] of Object.entries(expected)) {
      expect(resolveShortcut(SHORTCUTS, [second], prefix, IN_PROJECT), `G ${second.toUpperCase()}`).toMatchObject({
        type: 'run',
        shortcut: { id },
      });
    }
  });

  it('和弦优先于同键的单步快捷键：G T 进时间机器，不切主题', () => {
    const direct = resolveShortcut(SHORTCUTS, ['t'], null, IN_PROJECT);
    expect(direct).toMatchObject({ type: 'run', shortcut: { id: 'theme' } });
    expect(resolveShortcut(SHORTCUTS, ['t'], 'g', IN_PROJECT)).toMatchObject({
      type: 'run',
      shortcut: { id: 'go-timeline' },
    });
  });

  it('G 之后接无效键不执行任何动作', () => {
    expect(resolveShortcut(SHORTCUTS, ['x'], 'g', IN_PROJECT)).toEqual({ type: 'none' });
  });

  it('再按一次前缀键会重新开始等待，而不是命中别的和弦', () => {
    expect(resolveShortcut(SHORTCUTS, ['g'], 'g', IN_PROJECT)).toMatchObject({ type: 'chord' });
  });

  it('未接入项目时 G 不是和弦前缀', () => {
    expect(resolveShortcut(SHORTCUTS, ['g'], null, ON_LANDING)).toEqual({ type: 'none' });
  });
});

describe('生效条件', () => {
  it('样本数字键只在落地页生效，避免替换正在分析的项目', () => {
    expect(resolveShortcut(SHORTCUTS, ['2'], null, ON_LANDING)).toMatchObject({
      type: 'run',
      shortcut: { id: 'sample-2' },
    });
    expect(resolveShortcut(SHORTCUTS, ['2'], null, IN_PROJECT)).toEqual({ type: 'none' });
  });

  it('需要项目的快捷键在落地页不生效', () => {
    expect(resolveShortcut(SHORTCUTS, ['c'], null, ON_LANDING)).toEqual({ type: 'none' });
    expect(resolveShortcut(SHORTCUTS, ['c'], null, IN_PROJECT)).toMatchObject({
      type: 'run',
      shortcut: { id: 'compile' },
    });
  });

  it('画布快捷键只在架构视图生效', () => {
    expect(resolveShortcut(SHORTCUTS, ['r'], null, IN_PROJECT)).toEqual({ type: 'none' });
    expect(resolveShortcut(SHORTCUTS, ['r'], null, { ...IN_PROJECT, view: 'architecture' })).toMatchObject({
      type: 'run',
      shortcut: { id: 'canvas-reset' },
    });
  });

  it('列表内快捷键不进全局解析，由列表获得焦点时自己处理', () => {
    for (const key of ['j', 'k', 'x', 'enter']) {
      expect(resolveShortcut(SHORTCUTS, [key], null, { ...IN_PROJECT, view: 'risks' }), key).toEqual({ type: 'none' });
    }
  });

  it('通用快捷键在任何视图都生效', () => {
    expect(resolveShortcut(SHORTCUTS, ['?'], null, ON_LANDING)).toMatchObject({
      type: 'run',
      shortcut: { id: 'help' },
    });
    expect(resolveShortcut(SHORTCUTS, ['t'], null, ON_LANDING)).toMatchObject({
      type: 'run',
      shortcut: { id: 'theme' },
    });
  });
});

describe('展示', () => {
  it('键位拆成键帽分组，和弦分两步', () => {
    expect(keyChips('G O').length).toBe(2);
    expect(keyChips('Ctrl+K')[0].length).toBe(2);
  });

  it('Ctrl 的展示名是单个 token', () => {
    expect(['Ctrl', '⌘']).toContain(formatKeyToken('ctrl'));
  });
});
