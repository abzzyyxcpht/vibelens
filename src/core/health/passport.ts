import type { HealthPassport } from '../types';
import { describeParseCoverage } from './parseCoverage';

const SANS = "'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
const MONO = "'Cascadia Mono', 'Consolas', 'SFMono-Regular', 'Menlo', monospace";
const PAPER = '#FAF9F5';
const INK = '#1E1F1C';
const INK2 = '#4A4C46';
const INK3 = '#7A7C73';
const LINE = '#DAD6CA';
const LINE_STRONG = '#BFBAAC';
const INDIGO = '#2E4A7D';
const SEAL_BLOCK = '#B23A2E';
const SEAL_WARN = '#B7791F';
const SEAL_OK = '#2F6B4F';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function sealColor(verdict: HealthPassport['verdict']): string {
  if (verdict === 'pass') return SEAL_OK;
  if (verdict === 'conditional' || verdict === 'incomplete') return SEAL_WARN;
  return SEAL_BLOCK;
}

function radarPoints(passport: HealthPassport, centerX: number, centerY: number, radius: number): string {
  return passport.axes
    .map((axis, index) => {
      const angle = (-Math.PI / 2) + (index * 2 * Math.PI) / passport.axes.length;
      const r = (radius * axis.value) / 100;
      const x = centerX + Math.cos(angle) * r;
      const y = centerY + Math.sin(angle) * r;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** 纯字符串 SVG，可被 canvas 以 2 倍尺寸栅格化，也可直接下载。 */
export function renderPassportSvg(passport: HealthPassport): string {
  const width = 880;
  const height = 560;
  const radarCx = 616;
  const radarCy = 268;
  const radarR = 118;
  const axes = passport.axes;
  const rings = [0.25, 0.5, 0.75, 1];

  const ringPolygons = rings
    .map((ratio) => {
      const points = axes
        .map((_, index) => {
          const angle = (-Math.PI / 2) + (index * 2 * Math.PI) / axes.length;
          const x = radarCx + Math.cos(angle) * radarR * ratio;
          const y = radarCy + Math.sin(angle) * radarR * ratio;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `<polygon points="${points}" fill="none" stroke="${LINE}" stroke-width="1" />`;
    })
    .join('');

  const axisLines = axes
    .map((_, index) => {
      const angle = (-Math.PI / 2) + (index * 2 * Math.PI) / axes.length;
      const x = radarCx + Math.cos(angle) * radarR;
      const y = radarCy + Math.sin(angle) * radarR;
      return `<line x1="${radarCx}" y1="${radarCy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${LINE}" stroke-width="1" />`;
    })
    .join('');

  const axisLabels = axes
    .map((axis, index) => {
      const angle = (-Math.PI / 2) + (index * 2 * Math.PI) / axes.length;
      const x = radarCx + Math.cos(angle) * (radarR + 26);
      const y = radarCy + Math.sin(angle) * (radarR + 26);
      const anchor = Math.abs(Math.cos(angle)) < 0.2 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end';
      return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="${anchor}" font-family="${SANS}" font-size="10.5" fill="${INK3}" letter-spacing="0.06em">${escapeXml(
        axis.label,
      )}</text>
      <text x="${x.toFixed(1)}" y="${(y + 18).toFixed(1)}" text-anchor="${anchor}" font-family="${MONO}" font-size="10.5" fill="${INK2}">${axis.value}</text>`;
    })
    .join('');

  const resolutionLines = passport.resolutions
    .slice(0, 4)
    .map(
      (line, index) =>
        `<text x="72" y="${430 + index * 21}" font-family="${SANS}" font-size="11.5" fill="${INK2}">${escapeXml(
          truncate(`${index + 1}. ${line}`, 46),
        )}</text>`,
    )
    .join('');

  const color = sealColor(passport.verdict);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="上线健康护照">
  <rect width="${width}" height="${height}" fill="${PAPER}" />
  <rect x="32" y="32" width="${width - 64}" height="${height - 64}" fill="none" stroke="${LINE_STRONG}" stroke-width="1" />
  <rect x="40" y="40" width="${width - 80}" height="${height - 80}" fill="none" stroke="${LINE}" stroke-width="1" />

  <text x="72" y="86" font-family="${MONO}" font-size="9.5" letter-spacing="0.18em" fill="${INK3}">VIBELENS · RELEASE HEALTH PASSPORT</text>
  <text x="72" y="128" font-family="${SANS}" font-size="26" font-weight="600" fill="${INK}">${escapeXml(
    truncate(passport.label, 22),
  )}</text>
  <line x1="72" y1="148" x2="${width - 72}" y2="148" stroke="${LINE}" stroke-width="1" />

  <text x="72" y="196" font-family="${MONO}" font-size="10" letter-spacing="0.14em" fill="${INK3}">READINESS</text>
  <text x="70" y="272" font-family="${MONO}" font-size="76" font-weight="600" fill="${INK}">${passport.readiness}</text>
  <text x="196" y="272" font-family="${MONO}" font-size="16" fill="${INK3}">/ 100</text>

  <rect x="72" y="296" width="232" height="34" fill="none" stroke="${color}" stroke-width="1" rx="2" />
  <text x="188" y="318" text-anchor="middle" font-family="${SANS}" font-size="14" font-weight="600" fill="${color}">${escapeXml(
    passport.verdictLabel,
  )}</text>

  <text x="72" y="368" font-family="${SANS}" font-size="12" fill="${INK2}">${escapeXml(
    truncate(passport.headline, 34),
  )}</text>

  <text x="72" y="404" font-family="${MONO}" font-size="9.5" letter-spacing="0.14em" fill="${INK3}">NEXT ACTIONS</text>
  ${resolutionLines}

  <text x="${radarCx}" y="112" text-anchor="middle" font-family="${MONO}" font-size="9.5" letter-spacing="0.14em" fill="${INK3}">FIVE-AXIS AUDIT</text>
  ${ringPolygons}
  ${axisLines}
  <polygon points="${radarPoints(passport, radarCx, radarCy, radarR)}" fill="${INDIGO}" fill-opacity="0.1" stroke="${INDIGO}" stroke-width="1.5" />
  ${axisLabels}

  <g transform="rotate(-8 760 470)">
    <rect x="694" y="440" width="132" height="60" fill="none" stroke="${color}" stroke-width="1.5" rx="2" />
    <text x="760" y="462" text-anchor="middle" font-family="${MONO}" font-size="8.5" letter-spacing="0.2em" fill="${color}">VIBELENS</text>
    <text x="760" y="484" text-anchor="middle" font-family="${MONO}" font-size="15" font-weight="600" letter-spacing="0.08em" fill="${color}">${passport.sealLabel}</text>
  </g>

  <line x1="72" y1="512" x2="${width - 72}" y2="512" stroke="${LINE}" stroke-width="1" />
  <text x="72" y="534" font-family="${MONO}" font-size="9" fill="${INK3}">${escapeXml(
    `${passport.files} FILES · ${passport.loc} LOC · ${passport.packages} PKG · ${passport.blockers} BLOCKER · ${passport.cycles} SCC`,
  )}</text>
  <text x="${width - 72}" y="534" text-anchor="end" font-family="${MONO}" font-size="9" fill="${INK3}">${escapeXml(
    `${passport.fingerprint.toUpperCase()} · ${passport.generatedAt.slice(0, 16).replace('T', ' ')}`,
  )}</text>
</svg>`;
}

function markdownLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().replace(/[\\`*_\[\]()<>|~]/g, '\\$&');
}

export function renderPassportSummary(passport: HealthPassport, preset: string, degraded: boolean): string {
  const scope = preset === 'security' ? '安全规则' : preset === 'deploy-ready' ? '部署规则' : '项目规则';
  return [
    '> **码镜 VibeLens 上线健康护照** · ' + markdownLabel(passport.label),
    `> ${scope}扫描就绪分 **${passport.readiness} / 100** · 阻断 ${passport.blockers} · 警示 ${passport.warnings} · 风险包 ${passport.packageRisks} · 循环依赖 ${passport.cycles} 组`,
    `> 快照 ${passport.generatedAt} · ${describeParseCoverage(passport.parseCoverage, passport.files)}${degraded ? ' · 供应链核验降级' : ''} · 构建与运行时须另行验证。`,
  ].join('\n');
}

export function renderPassportMarkdown(passport: HealthPassport): string {
  const rows = passport.axes.map((axis) => `| ${axis.label} | ${axis.value} |`).join('\n');
  return `# 上线健康护照 · ${markdownLabel(passport.label)}

**综合就绪分 ${passport.readiness} / 100 · ${passport.verdictLabel}**

${passport.headline}

解析范围：${describeParseCoverage(passport.parseCoverage, passport.files)}

| 维度 | 分数 |
|---|---|
${rows}

| 指标 | 数值 |
|---|---|
| 阻断缺陷 | ${passport.blockers} |
| 警示缺陷 | ${passport.warnings} |
| 文件 / 行数 | ${passport.files} / ${passport.loc.toLocaleString('zh-CN')} |
| 依赖包 | ${passport.packages}（风险 ${passport.packageRisks}） |
| 循环依赖 | ${passport.cycles} 组 |

## 放行前动作

${passport.resolutions.map((line) => `- ${line}`).join('\n')}

---

- 项目指纹：\`${passport.fingerprint}\`
- 生成时间：${passport.generatedAt}
- 生成方式：码镜 VibeLens 端侧确定性审计（不上传源码）
`;
}

export const PASSPORT_SIZE = { width: 880, height: 560 };
