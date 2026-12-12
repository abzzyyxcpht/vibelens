import { useMemo } from 'react';
import { LAYER_LABEL, SEVERITY_LABEL } from '../core/types';
import { formatNumber } from '../core/utils/hash';
import { useAppStore } from '../state/store';
import { EndpointProbe } from './EndpointProbe';

export function BlastRadiusPanel() {
  const blast = useAppStore((state) => state.blast);
  const graph = useAppStore((state) => state.graph);
  const findings = useAppStore((state) => state.findings);
  const selectedFindingId = useAppStore((state) => state.selectedFindingId);
  const checkedIds = useAppStore((state) => state.checkedIds);
  const parsed = useAppStore((state) => state.parsed);
  const supplyEvidence = useAppStore((state) => state.supplyEvidence);
  const semanticRoles = useAppStore((state) => state.semanticRoles);
  const focusNode = useAppStore((state) => state.focusNode);
  const setChecked = useAppStore((state) => state.setChecked);
  const setTab = useAppStore((state) => state.setTab);
  const openSource = useAppStore((state) => state.openSource);
  const setOverlay = useAppStore((state) => state.setOverlay);
  const setView = useAppStore((state) => state.setView);

  const selectedFinding = useMemo(
    () => findings.find((finding) => finding.id === selectedFindingId) ?? null,
    [findings, selectedFindingId],
  );

  const targetNode = useMemo(
    () => (blast ? graph.nodes.find((node) => node.kind === 'file' && node.path === blast.targetPath) ?? null : null),
    [blast, graph.nodes],
  );
  const targetParsed = useMemo(
    () => (blast && blast.targetKind === 'file' ? parsed.find((item) => item.path === blast.targetPath) ?? null : null),
    [blast, parsed],
  );
  const endpoints = useMemo(
    () => (targetParsed?.endpoints ?? []).filter((endpoint) => /^https?:\/\//i.test(endpoint.url)),
    [targetParsed],
  );
  const routes = targetParsed?.routes ?? [];

  const packageEvidence = useMemo(
    () =>
      blast?.targetKind === 'package' && blast.packageName
        ? Object.values(supplyEvidence).find(
            (item) => item.packageName === blast.packageName && item.ecosystem === blast.ecosystem,
          ) ?? null
        : null,
    [blast, supplyEvidence],
  );

  if (!blast) {
    return (
      <div className="panel-scroll">
        <div className="blast-empty">
          在画布点击任意文件或外部包节点，或在缺陷列表点击任意缺陷，立即计算上下游冲击波、手术靶点与冻结白名单。
        </div>
      </div>
    );
  }

  const isPackage = blast.targetKind === 'package';
  const packageName = blast.packageName ?? blast.targetPath;
  const targetFindings = isPackage
    ? findings.filter((finding) => finding.scope.kind === 'package' && finding.scope.packageName === packageName)
    : findings.filter((finding) => finding.file === blast.targetPath);
  const allChecked =
    targetFindings.length > 0 && targetFindings.every((finding) => checkedIds.includes(finding.id));
  const filledSegments = Math.round(blast.score / 10);
  const high = blast.score >= 60;
  const semanticRole = !isPackage ? semanticRoles[blast.targetPath] : undefined;

  return (
    <div className="panel-scroll">
      <div className="blast-scroll">
        <div className="blast-target">
          <div className="path">{isPackage ? `pkg:${blast.ecosystem}:${packageName}` : blast.targetPath}</div>
          <div className="sub">
            {isPackage
              ? `${packageEvidence?.ecosystem ?? blast.ecosystem} · ${packageEvidence?.requestedVersion ?? '未声明版本'} → ${
                  packageEvidence?.resolvedVersion ?? 'unknown'
                } · ${blast.directImporters.length} 个直接引用文件`
              : `${targetNode ? LAYER_LABEL[targetNode.layer] : '未知层'} · ${targetNode?.loc ?? 0} 行`}
          </div>
          {selectedFinding && <div className="finding-title">
            {selectedFinding.origin === 'semantic' ? 'AI 建议 · ' : ''}{selectedFinding.title}
          </div>}
          {semanticRole && <div className="semantic-note-block">AI 语义：{semanticRole}</div>}
          <div className="blast-context-actions">
            {!isPackage && <button type="button" className="btn tiny" onClick={() => openSource(blast.targetPath, selectedFinding?.line)}>查看源码</button>}
            {!isPackage && <button type="button" className="btn tiny" onClick={() => setOverlay('capsule')}>TRAE 上下文包</button>}
            {selectedFinding && <button type="button" className="btn tiny" onClick={() => setView('risks')}>查看风险证据</button>}
          </div>
        </div>

        <div className="score-row">
          <span className="score-label">影响指数</span>
          <div className="score-bar" aria-hidden="true">
            {Array.from({ length: 10 }, (_, index) => (
              <span
                key={index}
                className={`score-seg ${index < filledSegments ? 'on' : ''} ${high ? 'high' : ''}`}
              />
            ))}
          </div>
          <span className="score-value">{blast.score}</span>
        </div>

        <p className="blast-impact-summary">{blast.directImporters.length} 个文件直接引用此{isPackage ? '依赖包' : '文件'}，另有 {blast.transitiveImporters.length} 个文件通过其他模块引用它。</p>
        <details className="blast-metrics-detail">
          <summary>影响范围 · {blast.metrics.affectedFiles} 个文件</summary>
          <div className="metric-grid">
            <div className="metric">
              <div className="metric-label">波及文件</div>
              <div className="metric-value">{formatNumber(blast.metrics.affectedFiles)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">影响行数</div>
              <div className="metric-value">{formatNumber(blast.metrics.affectedLoc)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">跨层边</div>
              <div className="metric-value">{formatNumber(blast.metrics.crossLayerEdges)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">外部契约</div>
              <div className="metric-value">{formatNumber(blast.metrics.externalContracts)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">环内文件</div>
              <div className="metric-value">{formatNumber(blast.metrics.cycleMembers)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">扇入 / 扇出</div>
              <div className="metric-value">
                {blast.metrics.fanIn}/{blast.metrics.fanOut}
              </div>
            </div>
          </div>
        </details>

        {routes.length > 0 && (
          <>
            <div className="section-head">
              <h3>服务端路由</h3>
              <span>{routes.length}</span>
            </div>
            <div className="route-list">
              {routes.map((route) => (
                <div className="route-row" key={`${route.method}:${route.path}:${route.line}`}>
                  <span className="probe-method">{route.method}</span>
                  <span className="probe-url">{route.path}</span>
                  <span className="probe-line">L{route.line}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <EndpointProbe endpoints={endpoints} />

        {isPackage && (
          <>
            <div className="section-head">
              <h3>供应链证据</h3>
              <span>{packageEvidence?.sources.join(' / ') || '等待核验'}</span>
            </div>
            {packageEvidence ? (
              <div className="supply-panel">
                <div className="supply-meta">
                  <span className={`stamp ${packageEvidence.risk === 'blocker' ? 'blocker' : packageEvidence.risk === 'warning' ? 'warning' : packageEvidence.risk === 'ok' ? 'ok' : 'missing'}`}>
                    {packageEvidence.risk === 'blocker' || packageEvidence.risk === 'warning' ? SEVERITY_LABEL[packageEvidence.risk] : packageEvidence.risk === 'ok' ? '正常' : '待确认'}
                  </span>
                  <span>{packageEvidence.licenses.join(' / ') || '许可证未知'}</span>
                  <span>{typeof packageEvidence.scorecard === 'number' ? `评分 ${packageEvidence.scorecard.toFixed(1)}` : '评分 —'}</span>
                  <span>{packageEvidence.safeVersion ? `建议版本 ${packageEvidence.safeVersion}` : '暂无已知安全版本'}</span>
                </div>
                <ul className="supply-reasons">
                  {packageEvidence.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                {packageEvidence.vulnerabilities.length > 0 && (
                  <div className="supply-vulns">
                    {packageEvidence.vulnerabilities.slice(0, 6).map((vuln) => (
                      <a
                        key={vuln.id}
                        className="supply-vuln"
                        href={vuln.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span>{vuln.id}</span>
                        <span>{vuln.severity}</span>
                        <span>{vuln.fixed ? `修复于 ${vuln.fixed}` : '未记录修复版本'}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="blank-note">供应链核验尚未返回；当前仍可执行结构冲击波与契约编译。</div>
            )}

            <div className="section-head">
              <h3>直接引用文件</h3>
              <span>{blast.directImporters.length}</span>
            </div>
            <div className="file-list">
              {blast.directImporters.length === 0 && <div className="blank-note">没有源码文件直接 import 该包。</div>}
              {blast.directImporters.map((path) => (
                <button key={path} className="file-item" type="button" onClick={() => focusNode(path)}>
                  <div className="path">{path}</div>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="section-head">
          <h3>允许修改的靶点</h3>
          <span>{blast.surgicalTargets.length}</span>
        </div>
        <div className="file-list">
          {blast.surgicalTargets.map((target) => (
            <button
              key={target.path}
              className="file-item"
              type="button"
              onClick={() => target.path === blast.targetPath ? openSource(target.path, selectedFinding?.line) : focusNode(target.path)}
              title={target.path === blast.targetPath ? '打开靶点源码' : '查看该文件的影响范围'}
            >
              <div className="path">{target.path}</div>
              <div className="reason">
                {target.reason}
                {target.findingIds.length > 0 ? ` · 关联 ${target.findingIds.length} 条缺陷` : ''}
              </div>
            </button>
          ))}
        </div>

        <div className="section-head">
          <h3>冻结文件</h3>
          <span>{blast.frozenWhitelist.length}</span>
        </div>
        <div className="file-list">
          {blast.frozenWhitelist.length === 0 && <div className="blank-note">当前靶点没有需要冻结的文件。</div>}
          {blast.frozenWhitelist.map((item) => (
            <div className="file-item" key={item.path}>
              <div className="path">
                {item.path}
              </div>
              <div className="reason">
                {item.reason} · 深度 {item.depth}
              </div>
            </div>
          ))}
        </div>

        <div className="section-head">
          <h3>算法结论</h3>
        </div>
        <ul className="narrative">
          {blast.narrative.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        <div className="blast-actions">
          <button
            className="btn tiny"
            type="button"
            disabled={targetFindings.length === 0}
            onClick={() => setChecked(targetFindings.map((finding) => finding.id), !allChecked)}
          >
            {allChecked ? '取消勾选' : '勾选'}
            {isPackage ? '该包' : '该靶点'} {targetFindings.length} 条
          </button>
          <button className="btn tiny primary" type="button" onClick={() => setTab('contract')}>
            契约编译
          </button>
        </div>
      </div>
    </div>
  );
}
