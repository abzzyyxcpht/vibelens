import { useEffect, useMemo, useState } from 'react';
import type { WorkspaceView } from '../state/store';
import { useAppStore } from '../state/store';

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: string;
  keepOverlay?: boolean;
  run: () => void;
}

interface Props {
  onClose: () => void;
}

const VIEWS: { id: WorkspaceView; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'architecture', label: '架构' },
  { id: 'risks', label: '风险中心' },
  { id: 'repair', label: '修复工作室' },
  { id: 'timeline', label: '时间机器' },
  { id: 'launch', label: '发射台' },
];

export function CommandPalette({ onClose }: Props) {
  const [active, setActive] = useState(0);
  const files = useAppStore((state) => state.files);
  const findings = useAppStore((state) => state.findings);
  const desktop = useAppStore((state) => state.desktop);
  const theme = useAppStore((state) => state.theme);
  const rulePreset = useAppStore((state) => state.rulePreset);
  const setView = useAppStore((state) => state.setView);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setTheme = useAppStore((state) => state.setTheme);
  const loadSample = useAppStore((state) => state.loadSample);
  const focusNode = useAppStore((state) => state.focusNode);
  const focusFinding = useAppStore((state) => state.focusFinding);
  const setWatching = useAppStore((state) => state.setWatching);
  const refreshDesktopProject = useAppStore((state) => state.refreshDesktopProject);
  const setRulePreset = useAppStore((state) => state.setRulePreset);
  const scanSupply = useAppStore((state) => state.scanSupply);
  const captureHealth = useAppStore((state) => state.captureHealth);

  const hasProject = files.length > 0;

  const rescan = () => {
    if (desktop) {
      void refreshDesktopProject();
      return;
    }
    setRulePreset(rulePreset);
    void scanSupply();
    void captureHealth({ compare: true });
  };

  const items = useMemo(() => {
    const list: CommandItem[] = [];
    if (hasProject) {
      for (const view of VIEWS) {
        list.push({
          id: view.id,
          label: view.label,
          hint: '切换视图',
          group: '视图',
          run: () => setView(view.id),
        });
      }
    }
    list.push(
      {
        id: 'theme',
        label: theme === 'gallery' ? '切换到暗室主题' : '切换到画廊主题',
        hint: theme === 'gallery' ? 'Darkroom' : 'Gallery',
        group: '外观',
        run: () => setTheme(theme === 'gallery' ? 'darkroom' : 'gallery'),
      },
      {
        id: 'passport',
        label: '打开上线健康护照',
        hint: '五维就绪分',
        group: '导出',
        keepOverlay: true,
        run: () => setOverlay('passport'),
      },
      {
        id: 'settings',
        label: '打开设置',
        hint: '外观 / 动效 / 密度',
        group: '设置',
        keepOverlay: true,
        run: () => setOverlay('settings'),
      },
      {
        id: 'rules',
        label: '打开规则与扩展',
        hint: '规则集',
        group: '设置',
        keepOverlay: true,
        run: () => setOverlay('rules'),
      },
      {
        id: 'guide',
        label: '打开 60 秒闭环演示',
        hint: '5 步',
        group: '帮助',
        keepOverlay: true,
        run: () => setOverlay('guide'),
      },
    );
    if (hasProject) {
      list.push({
        id: 'rescan',
        label: '重新扫描当前项目',
        hint: desktop ? '桌面完整复检' : '本地规则 + 供应链',
        group: '操作',
        run: rescan,
      });
    }
    if (desktop) {
      list.push(
        {
          id: 'watch',
          label: desktop.watching ? '暂停文件监听' : '恢复文件监听',
          hint: 'Live Sentinel',
          group: '桌面',
          run: () => void setWatching(!desktop.watching),
        },
        {
          id: 'refresh',
          label: '完整复检桌面项目',
          hint: desktop.name,
          group: '桌面',
          run: () => void refreshDesktopProject(),
        },
      );
    }
    list.push(
      {
        id: 'sample-saas',
        label: '载入样本：SaaS 运营台',
        hint: '内置样本',
        group: '样本',
        run: () => void loadSample('saas-ops-console'),
      },
      {
        id: 'sample-ghpages',
        label: '载入样本：静态发布',
        hint: '内置样本',
        group: '样本',
        run: () => void loadSample('ghpages-hollow-launch'),
      },
      {
        id: 'sample-xss',
        label: '载入样本：评论区',
        hint: '内置样本',
        group: '样本',
        run: () => void loadSample('xss-coupling-lab'),
      },
    );
    if (hasProject) {
      for (const file of files.slice(0, 8)) {
        list.push({
          id: 'file-' + file.path,
          label: file.path,
          hint: '打开架构并定位',
          group: '文件',
          run: () => {
            focusNode(file.path);
            setView('architecture');
          },
        });
      }
      for (const finding of findings.slice(0, 8)) {
        list.push({
          id: 'finding-' + finding.id,
          label: finding.title,
          hint: finding.ruleId + ' · ' + finding.severity,
          group: '缺陷',
          run: () => {
            focusFinding(finding.id, { keepTab: true });
            setView('risks');
          },
        });
      }
    }
    return list;
  }, [
    desktop,
    files,
    findings,
    focusFinding,
    focusNode,
    hasProject,
    loadSample,
    refreshDesktopProject,
    rulePreset,
    scanSupply,
    setOverlay,
    setRulePreset,
    setTheme,
    setView,
    setWatching,
    theme,
    captureHealth,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActive((current) => Math.min(items.length - 1, current + 1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((current) => Math.max(0, current - 1));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = items[active];
        if (item) {
          item.run();
          if (!item.keepOverlay) onClose();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, items, onClose]);

  return (
    <div
      className="cmd-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="命令面板"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cmd-panel">
        <div className="cmd-head">
          <span className="cmd-mark mono">⌘K</span>
          <span>命令面板</span>
          <span className="cmd-hint mono">{items.length} 项</span>
        </div>
        <div className="cmd-list" role="listbox">
          {items.map((item, index) => (
            <button
              key={item.id}
              className={index === active ? 'cmd-item active' : 'cmd-item'}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onClick={() => {
                item.run();
                if (!item.keepOverlay) onClose();
              }}
            >
              <span className="cmd-item-main">
                <b>{item.label}</b>
                {item.hint && <em>{item.hint}</em>}
              </span>
              <span className="cmd-item-group">{item.group}</span>
            </button>
          ))}
        </div>
        <div className="cmd-foot">
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
