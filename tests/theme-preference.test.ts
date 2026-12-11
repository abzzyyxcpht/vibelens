import { describe, expect, it } from 'vitest';
import { useAppStore } from '../src/state/store';

describe('主题偏好不随项目生命周期重置', () => {
  it('返回首页后仍是本次会话切换过的主题', () => {
    useAppStore.getState().setTheme('darkroom');
    useAppStore.getState().reset();
    expect(useAppStore.getState().theme).toBe('darkroom');
  });

  it('接入新项目（即使接入失败）后仍保留主题', async () => {
    useAppStore.getState().setTheme('gallery');
    // 空文件集会在建图之前失败，不会启动 Worker，但会走完整的状态重置路径。
    await useAppStore.getState().ingestRaw({ kind: 'sample', label: '空样本' }, [], false);
    expect(useAppStore.getState().phase).toBe('error');
    expect(useAppStore.getState().theme).toBe('gallery');
  });
});
