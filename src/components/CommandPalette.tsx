import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { renderMermaidGraph } from '../core/graph/mermaid';
import { buildOnboardingBrief, renderOnboardingMarkdown } from '../core/health/onboarding';
import { renderSarifJson } from '../core/health/sarif';
import { downloadText } from '../core/ingest/download';
import { copyWithFeedback } from '../lib/clipboard';
import { fuzzyMatch, splitByRanges } from '../core/palette/match';
import { searchCommands, type SearchableCommand } from '../core/palette/search';
import { ruleRegistry } from '../core/registry';
import { LAYER_LABEL, SEVERITY_LABEL } from '../core/types';
import { safeFileName } from '../lib/export';
import { recentWorkspaces, bookmarkRepoTarget } from '../state/workspaceHistory';
import { SAMPLE_PROJECTS } from '../samples/manifest';
import { toggledTheme, useAppStore, type WorkspaceView } from '../state/store';
import { notify } from '../state/toast';
import { Icon, type IconName } from './icons';
import { useDialogFocus } from './useDialogFocus';

interface Command extends SearchableCommand {
  id: string;
  hint: string;
  icon: IconName;
  run(): void;
}
const VIEWS: [WorkspaceView, string][] = [
  ['overview', '项目总览'],
  ['architecture', '架构探索'],
  ['risks', '风险中心'],
  ['repair', '修复工作台'],
  ['timeline', '时间机器'],
  ['launch', '发射台'],
];
const GROUPS = ['页面', '文件', '模块', '风险', '规则', '项目', '操作'];
const PAGE_SIZE = 36;

/** 与搜索同一套匹配算法：把每个词命中的区间合并后标出来，没有命中（例如只匹配了关键词）就原样显示。 */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const ranges: [number, number][] = [];
  for (const term of terms) {
    for (const range of fuzzyMatch(term, text)?.ranges ?? []) ranges.push(range);
  }
  if (ranges.length === 0) return <>{text}</>;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return (
    <>
      {splitByRanges(text, merged).map((part, index): ReactNode =>
        part.hit ? <mark key={index}>{part.text}</mark> : <Fragment key={index}>{part.text}</Fragment>,
      )}
    </>
  );
}

export function CommandPalette({ onClose }: { onClose(): void }) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const input = useRef<HTMLInputElement>(null);
  const { ref, trapTab } = useDialogFocus<HTMLDivElement>('.cmd-input');
  const files = useAppStore((s) => s.files);
  const findings = useAppStore((s) => s.findings);
  const nodes = useAppStore((s) => s.graph.nodes);
  const source = useAppStore((s) => s.source);
  const desktop = useAppStore((s) => s.desktop);
  const theme = useAppStore((s) => s.theme);

  const entries = useMemo(() => {
    const state = useAppStore.getState();
    const list: Command[] = [];
    function add(
      id: string,
      group: string,
      label: string,
      hint: string,
      icon: IconName,
      run: () => void,
      aliases = '',
    ) {
      list.push({ id, group, label, hint, icon, run, keywords: [hint, aliases].join(' ') });
    }
    if (files.length) {
      for (const [id, label] of VIEWS) add(id, '页面', label, '打开工作区', id, () => state.setView(id), id);
      add(
        'source',
        '页面',
        '源码显微镜',
        '浏览本地文件',
        'file',
        () => state.setOverlay('source'),
        'source code',
      );
      add('passport', '操作', '上线健康护照', '查看与导出报告', 'award', () => state.setOverlay('passport'));
      add(
        'model-provider',
        '操作',
        '配置模型供应商',
        '设置 DeepSeek / 豆包 / 通义千问 / Gemini / OpenAI / Claude / Ollama 等 12 家接口',
        'zap',
        () => state.openSettings('model'),
        'llm model provider api deepseek gemini openai claude ollama qwen doubao kimi',
      );
      add(
        'context-capsule',
        '操作',
        '生成 TRAE 上下文手术包',
        '按 AST 切片与只读护栏压缩模块上下文并估算 Token',
        'layers',
        () => state.setOverlay('capsule'),
        'trae context capsule token prompt slice',
      );
      add(
        'export-onboarding',
        '操作',
        '导出架构导读 ARCHITECTURE.md',
        '基于真实 AST 生成阅读路线与接口清单',
        'download',
        () => {
          const current = useAppStore.getState();
          const brief = buildOnboardingBrief({
            label: current.source?.label ?? '未命名项目',
            files: current.files,
            parsed: current.parsed,
            graph: current.graph,
            dependencies: current.dependencies,
            findings: current.findings,
          });
          downloadText(`${safeFileName(current.source?.label ?? 'vibelens')}-ARCHITECTURE.md`, renderOnboardingMarkdown(brief));
          notify('已导出架构导读 ARCHITECTURE.md', { key: 'onboarding-md', tone: 'ok' });
        },
        'architecture onboarding doc markdown',
      );
      add(
        'export-sarif',
        '操作',
        '导出 SARIF 2.1.0 安全报告',
        '兼容 GitHub Code Scanning 与 VS Code SARIF 查看器',
        'shield',
        () => {
          const current = useAppStore.getState();
          const label = current.source?.label ?? 'vibelens';
          const json = renderSarifJson({ label, findings: current.findings });
          downloadText(`${safeFileName(label)}.sarif.json`, json);
          notify('已导出 SARIF 2.1.0 安全审计报告', { key: 'cmd-sarif', tone: 'ok' });
        },
        'sarif security github code scanning json audit',
      );
      add(
        'copy-mermaid',
        '操作',
        '复制 Mermaid 架构图',
        '基于真实 AST 导出四层子图与循环边流程图源码',
        'architecture',
        () => {
          const current = useAppStore.getState();
          const result = renderMermaidGraph(current.graph, current.findings);
          const trimmedHint = result.trimmed
            ? `；已裁剪，仅核心风险子图（${result.nodeCount}/${result.totalFileCount} 文件）`
            : '';
          void copyWithFeedback(
            result.code,
            `已复制 Mermaid 架构图（${result.nodeCount} 节点 · ${result.edgeCount} 边）${trimmedHint}`,
          );
        },
        'mermaid flowchart diagram graph markdown export',
      );
      add(
        'rescan',
        '操作',
        '重新扫描当前项目',
        desktop ? '桌面完整复检' : '本地规则与供应链复检',
        'refresh',
        () => {
          const current = useAppStore.getState();
          if (current.desktop) void current.refreshDesktopProject();
          else {
            current.setRulePreset(current.rulePreset);
            void current.scanSupply();
          }
        },
      );
      if (source)
        add('project', '项目', source.label, '当前项目 · 打开总览', 'box', () => state.setView('overview'));
    }
    add(
      'paste-snippet',
      '操作',
      '粘贴代码片段快检',
      '直接粘贴 JS / TS / Python / Go 代码分析',
      'file',
      () => state.setOverlay('paste'),
      'paste snippet quick code',
    );
    add(
      'settings',
      '操作',
      '打开设置',
      '外观、显示与隐私',
      'settings',
      () => state.setOverlay('settings'),
      'settings',
    );
    add(
      'theme',
      '操作',
      toggledTheme(theme) === 'gallery' ? '切换到浅色主题' : '切换到深色主题',
      '外观',
      'sun',
      () => state.setTheme(toggledTheme(theme)),
      'theme gallery dark light 暗室 画廊',
    );
    add('rules', '操作', '规则与扩展', '查看规则、导入规则包', 'book', () => state.setOverlay('rules'));
    add('guide', '操作', '打开演示', '跟随样本完成修复流程', 'play', () => state.setOverlay('guide'));
    add('keys', '操作', '快捷键', '按场景查找操作', 'keyboard', () => state.setOverlay('shortcuts'));
    if (desktop) {
      add(
        'watch',
        '操作',
        desktop.watching ? '暂停文件监听' : '恢复文件监听',
        desktop.name,
        'eye',
        () => void state.setWatching(!desktop.watching),
      );
      add(
        'refresh',
        '操作',
        '完整复检桌面项目',
        desktop.name,
        'refresh',
        () => void state.refreshDesktopProject(),
      );
    }
    for (const item of recentWorkspaces()) {
      if (item.kind === 'sample' || item.projectId === source?.projectId) continue;
      const target = bookmarkRepoTarget(item);
      add(
        'recent-' + item.projectId,
        '项目',
        item.label,
        target ? '重新读取此版本的公开仓库' : item.kind === 'snippet' ? '重新粘贴本地片段' : '重新选择本地项目',
        'timeline',
        () => {
          if (target) void state.ingestGithubRepo(target);
          else if (item.kind === 'snippet') state.setOverlay('paste');
          else if (item.kind === 'folder' && window.vibelens?.isDesktop) void state.bindDesktopProject();
          else
            document
              .getElementById(item.kind === 'zip' ? 'open-project-zip' : 'open-project-folder')
              ?.click();
        },
      );
    }
    for (const sample of SAMPLE_PROJECTS) {
      add(
        'sample-' + sample.id,
        '项目',
        sample.title,
        '载入内置样本',
        'box',
        () => void state.loadSample(sample.id),
        sample.id + ' ' + sample.focus.join(' '),
      );
    }
    for (const file of files)
      add('file-' + file.path, '文件', file.path.split('/').at(-1) ?? file.path, file.path, 'file', () =>
        state.openSource(file.path),
      );
    for (const node of nodes) {
      const pkg = node.kind === 'package';
      add(
        'node-' + node.id,
        '模块',
        node.path,
        pkg ? '外部依赖 · 定位架构' : LAYER_LABEL[node.layer] + ' · 定位架构',
        'architecture',
        () => {
          if (pkg) state.focusPackage(node.path);
          else state.focusNode(node.path);
          state.setView('architecture');
        },
      );
    }
    for (const f of findings) {
      const where = f.file + ':' + f.line;
      add(
        'risk-' + f.id,
        '风险',
        f.title,
        [f.origin === 'semantic' ? 'AI 建议 · 待核实' : SEVERITY_LABEL[f.severity], f.ruleId, where].join(
          ' · ',
        ),
        'risks',
        () => {
          state.focusFinding(f.id, { keepTab: true });
          state.setView('risks');
        },
        f.cwe,
      );
    }
    for (const rule of ruleRegistry.list())
      add(
        'rule-' + rule.id,
        '规则',
        rule.id + ' · ' + rule.title,
        rule.category,
        'book',
        () => state.openRule(rule.id),
        rule.description,
      );
    return list;
  }, [desktop, files, findings, nodes, source, theme]);

  const results = useMemo(() => searchCommands(entries, query, scope), [entries, query, scope]);
  const terms = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const visible = results.slice(0, limit);
  const selected = Math.min(active, visible.length - 1);
  useEffect(() => {
    ref.current?.querySelector('.cmd-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [ref, selected, query, scope]);
  const choose = (command: Command) => {
    onClose();
    command.run();
  };
  function changeScope(value: string) {
    setScope(value);
    setActive(0);
    setLimit(PAGE_SIZE);
    input.current?.focus();
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    trapTab(event);
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.target !== input.current) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.max(0, Math.min(results.length - 1, selected + (event.key === 'ArrowDown' ? 1 : -1)));
      if (next >= limit) setLimit(limit + PAGE_SIZE);
      setActive(next);
    } else if (event.key === 'Enter' && visible[selected]) {
      event.preventDefault();
      choose(visible[selected]);
    }
  }
  return (
    <div
      className="cmd-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-panel" ref={ref} onKeyDown={onKey} tabIndex={-1}>
        <div className="cmd-head">
          <Icon name="search" size={20} />
          <input
            ref={input}
            className="cmd-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-results"
            aria-activedescendant={selected >= 0 ? 'command-option-' + selected : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setLimit(PAGE_SIZE);
            }}
            aria-label="搜索工作区"
            placeholder="搜索文件、风险、规则或操作…"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn quiet tiny" onClick={onClose} type="button" aria-label="关闭命令面板">
            <Icon name="close" />
          </button>
        </div>
        <div className="cmd-scopes" role="group" aria-label="搜索范围">
          {['', ...GROUPS].map((g) => (
            <button type="button" key={g} aria-pressed={scope === g} onClick={() => changeScope(g)}>
              {g || '全部'}
            </button>
          ))}
        </div>
        <div className="cmd-list" id="command-results" role="listbox" aria-label="搜索结果">
          {!visible.length && (
            <div className="cmd-empty">
              <b>没有匹配项</b>
              <span>换一个关键词，或选择「全部」扩大范围。</span>
            </div>
          )}
          {visible.map((item, index) => (
            <button
              className={'cmd-item' + (selected === index ? ' active' : '')}
              key={item.id}
              id={'command-option-' + index}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={selected === index}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(item)}
            >
              <Icon name={item.icon} />
              <span className="cmd-item-main">
                <b>
                  <Highlight text={item.label} terms={terms} />
                </b>
                <em>
                  <Highlight text={item.hint} terms={terms} />
                </em>
              </span>
              <span className="cmd-item-group">{item.group}</span>
            </button>
          ))}
        </div>
        <div className="cmd-foot">
          <span>{results.length} 项结果</span>
          {limit < results.length && (
            <button type="button" className="btn tiny quiet" onClick={() => setLimit(limit + PAGE_SIZE)}>
              显示更多
            </button>
          )}
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
        </div>
      </div>
    </div>
  );
}
