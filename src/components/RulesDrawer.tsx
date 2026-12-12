import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { RULE_PRESETS, ruleMatchesPreset } from '../core/audit/presets';
import {
  exportImportedRulePack,
  exportRuleManifest,
  importRulePack,
  listImportedRulePacks,
} from '../core/audit/rules';
import { ruleRegistry } from '../core/registry';
import type { RulePackSpec } from '../core/types';
import { downloadJson } from '../lib/export';
import { useAppStore } from '../state/store';
import { OverlayShell } from './OverlayShell';

const SEVERITY_LABEL: Record<string, string> = {
  blocker: '阻断',
  warning: '警示',
  missing: '缺失',
};

export function RulesDrawer() {
  const rulePreset = useAppStore((state) => state.rulePreset);
  const setRulePreset = useAppStore((state) => state.setRulePreset);
  const staticFindings = useAppStore((state) => state.staticFindings);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const ruleFocus = useAppStore((state) => state.ruleFocus);
  const [query, setQuery] = useState(ruleFocus ?? '');
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const close = () => setOverlay('none');

  const rules = useMemo(() => {
    void tick;
    const registry = ruleRegistry.list();
    return [...registry].sort((a, b) => a.id.localeCompare(b.id));
  }, [tick]);

  const packs = useMemo(() => {
    void tick;
    return listImportedRulePacks();
  }, [tick]);

  const hits = useMemo(() => {
    const map = new Map<string, number>();
    for (const finding of staticFindings) {
      map.set(finding.ruleId, (map.get(finding.ruleId) ?? 0) + 1);
    }
    return map;
  }, [staticFindings]);

  const matchingRules = rules.filter((rule) => [rule.id, rule.title, rule.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const activeCount = rules.filter((rule) => ruleMatchesPreset(rulePreset, rule)).length;

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const spec = JSON.parse(text) as RulePackSpec;
      const imported = importRulePack(spec);
      setTick((value) => value + 1);
      setNotice(
        imported > 0
          ? `已导入 ${imported} 条自定义规则，当前规则集已重新扫描。`
          : '规则已存在，未重复注册。',
      );
      setError(null);
      const state = useAppStore.getState();
      if (state.files.length > 0) state.setRulePreset(state.rulePreset);
    } catch (caught) {
      setNotice(null);
      setError(caught instanceof Error ? caught.message : '规则包解析失败');
    }
  };

  return (
    <OverlayShell
      title="规则与扩展"
      caption={`已注册 ${rules.length} 条规则 · 当前规则集启用 ${activeCount} 条`}
      wide
      onClose={close}
    >
      <section hidden={Boolean(ruleFocus && query)} className="vl-rules-section">
        <h3>预设规则集</h3>
        <div className="vl-preset-grid">
          {RULE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`vl-preset${preset.id === rulePreset ? ' active' : ''}`}
              type="button"
              aria-pressed={preset.id === rulePreset}
              onClick={() => setRulePreset(preset.id)}
            >
              <span>{preset.label}</span>
              <span className="vl-preset-caption">{preset.caption}</span>
            </button>
          ))}
        </div>
        <p className="vl-muted">切换规则集会立即重跑静态规则，供应链与语义深诊结果保持不变。</p>
      </section>

      <section hidden={Boolean(ruleFocus && query)} className="vl-rules-section">
        <h3>自定义规则包</h3>
        <div className="vl-rule-actions">
          <button className="btn" type="button" onClick={() => fileRef.current?.click()}>
            导入 JSON 规则包
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => downloadJson('vibelens-rule-manifest.json', exportRuleManifest())}
          >
            导出规则清单
          </button>
          {packs.map((pack) => (
            <button
              key={pack.name}
              className="btn quiet"
              type="button"
              onClick={() => {
                const content = exportImportedRulePack(pack.name);
                if (content) downloadJson(`${pack.name}.rulepack.json`, content);
              }}
            >
              导出 {pack.name}
            </button>
          ))}
        </div>
        <p className="vl-muted">
          规则包格式 <code className="mono">vibelens.rulepack/1</code>，单包最多 50 条，声明式正则 +
          扩展名白名单，不执行任意代码。
        </p>
        {notice && <p className="vl-notice">{notice}</p>}
        {error && <p className="vl-error">{error}</p>}
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onImport} />
      </section>

      <section className="vl-rules-section">
        <h3>规则清单</h3>
        <input className="text-input rule-search" type="search" aria-label="查找规则" placeholder="按编号、标题或类别查找规则" value={query} onChange={(event) => setQuery(event.target.value)} />
        <ul className="vl-rule-list">
          {matchingRules.map((rule) => {
            const enabled = ruleMatchesPreset(rulePreset, rule);
            const count = hits.get(rule.id) ?? 0;
            return (
              <li key={rule.id} className={enabled ? '' : 'off'}>
                <span className="vl-rule-id mono">{rule.id}</span>
                <span className="vl-rule-title">{rule.title}{query && <small>{rule.description}</small>}</span>
                <span className="vl-rule-meta mono">
                  {SEVERITY_LABEL[rule.severity] ?? rule.severity} · {rule.category} · {enabled ? `命中 ${count}` : '当前预设未启用'}
                </span>
              </li>
            );
          })}
        </ul>
        {!matchingRules.length && <p className="vl-muted">没有匹配的规则。</p>}
      </section>
    </OverlayShell>
  );
}
