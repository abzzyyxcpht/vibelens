import { describe, expect, it } from 'vitest';
import { prioritizeFindings } from '../src/core/audit/priority';
import { analyzeSample } from './helpers';
import { selectFindingPriorities, selectMeasuredPriorities } from '../src/state/findingPriorities';

describe('确定性风险优先级', () => {
  it('keeps optional semantic advice discoverable without elevating it into the measured overview', () => {
    const { graph, audit, files } = analyzeSample('xss-coupling-lab');
    const advice = { ...audit.findings[0], id: 'semantic-note', origin: 'semantic' as const };
    const combined = [...audit.findings, advice];
    expect(selectFindingPriorities(combined, graph, files)).toHaveLength(combined.length);
    const measured = selectMeasuredPriorities(combined, graph, files);
    expect(measured.map(({ finding }) => finding.id)).toEqual(prioritizeFindings(audit.findings, graph, files).map(({ finding }) => finding.id));
  });
  it('shares a ranking across workspace views and invalidates on each input revision', () => {
    const { graph, audit, files } = analyzeSample('xss-coupling-lab');
    const { findings } = audit;
    const first = selectFindingPriorities(findings, graph, files);
    expect(first).toEqual(prioritizeFindings(findings, graph, files));
    expect(selectFindingPriorities(findings, graph, files)).toBe(first);
    expect(selectFindingPriorities(findings, { ...graph }, files)).not.toBe(first);
    expect(selectFindingPriorities(findings, graph, [...files])).not.toBe(first);
    expect(selectFindingPriorities([], graph, files)).toEqual([]);
  });
  it('输出可解释依据并稳定排序', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const first = prioritizeFindings(analysis.audit.findings, analysis.graph, analysis.files);
    const second = prioritizeFindings([...analysis.audit.findings].reverse(), analysis.graph, analysis.files);

    expect(first.map((item) => item.finding.id)).toEqual(second.map((item) => item.finding.id));
    expect(first[0].score).toBeGreaterThanOrEqual(first.at(-1)!.score);
    expect(first[0].reasons.length).toBeGreaterThan(2);
    expect(first[0].reasons.every((reason) => reason.label.length > 0 && reason.evidence.length > 0)).toBe(true);
  });

  it('把入口可达性作为显式证据，而不是隐藏评分', () => {
    const analysis = analyzeSample('xss-coupling-lab');
    const prioritized = prioritizeFindings(analysis.audit.findings, analysis.graph, analysis.files);
    const reachable = prioritized.filter((item) => item.entryReachable);

    expect(reachable.length).toBeGreaterThan(0);
    expect(reachable.every((item) => item.reasons.some((reason) => reason.label === '入口可达'))).toBe(true);
  });
});
