import { computeBlastRadius } from '../graph/blastRadius';
import { recommendCycleBreaks } from '../graph/cycleBreak';
import {
  LAYER_LABEL,
  SEVERITY_LABEL,
  type ArchitectureGraph,
  type DependencyRef,
  type Finding,
  type ParsedFile,
  type SourceFile,
} from '../types';

export interface ContextCapsuleOptions {
  includeSource: boolean;
  includeCallers: boolean;
  includeCallees: boolean;
  includeGuard: boolean;
  maxSourceLines?: number;
}

export interface ContextCapsuleInput {
  projectLabel: string;
  targetPath: string;
  files: SourceFile[];
  parsed: ParsedFile[];
  graph: ArchitectureGraph;
  findings: Finding[];
  dependencies: DependencyRef[];
  options?: Partial<ContextCapsuleOptions>;
}

export interface CapsuleCallerContract {
  path: string;
  line: number;
  symbols: string[];
  excerpts: { line: number; text: string }[];
}

export interface CapsuleCalleeContract {
  path: string;
  layer: string;
  exports: string[];
  routes: string[];
}

export interface ContextCapsuleResult {
  targetPath: string;
  markdown: string;
  fullRepoTokens: number;
  capsuleTokens: number;
  savedTokens: number;
  savedPercent: number;
  callers: CapsuleCallerContract[];
  callees: CapsuleCalleeContract[];
  frozenPaths: string[];
  targetFindings: Finding[];
  truncatedSource: boolean;
}

const DEFAULT_OPTIONS: Required<ContextCapsuleOptions> = {
  includeSource: true,
  includeCallers: true,
  includeCallees: true,
  includeGuard: true,
  maxSourceLines: 220,
};

/** 确定性中英混合 Token 估算器（无需外置分词器）：ASCII 按 ~4 字符/tok，非 ASCII 按 ~1.5 字符/tok。 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let ascii = 0;
  let nonAscii = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) <= 127) ascii += 1;
    else nonAscii += 1;
  }
  return Math.max(1, Math.ceil(ascii / 4 + nonAscii / 1.5));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCallerExcerpts(
  source: SourceFile | undefined,
  importLine: number,
  symbols: string[],
): { line: number; text: string }[] {
  if (!source) return [];
  const lines = source.content.split(/\r?\n/);
  const picked = new Map<number, string>();

  if (importLine >= 1 && importLine <= lines.length) {
    picked.set(importLine, lines[importLine - 1]);
  }

  const cleanSymbols = symbols
    .map((sym) => sym.trim())
    .filter((sym) => sym.length >= 2 && sym !== '*' && sym !== 'default')
    .slice(0, 8);

  if (cleanSymbols.length > 0) {
    const pattern = new RegExp(`\\b(${cleanSymbols.map(escapeRegExp).join('|')})\\b`);
    for (let i = 0; i < lines.length && picked.size < 6; i += 1) {
      const lineNo = i + 1;
      if (picked.has(lineNo)) continue;
      if (pattern.test(lines[i])) picked.set(lineNo, lines[i]);
    }
  }

  return [...picked.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([line, text]) => ({ line, text: text.slice(0, 160) }));
}

function codeFenceLang(language: SourceFile['language']): string {
  if (language === 'ts') return 'ts';
  if (language === 'tsx') return 'tsx';
  if (language === 'jsx') return 'jsx';
  if (language === 'js') return 'js';
  if (language === 'python') return 'python';
  if (language === 'go') return 'go';
  if (language === 'vue') return 'vue';
  if (language === 'css') return 'css';
  if (language === 'html') return 'html';
  if (language === 'sql') return 'sql';
  if (language === 'json') return 'json';
  return 'text';
}

/**
 * 为任意选定文件编译「TRAE 上下文手术包」：
 * 即使零缺陷也可使用，只携带目标源码、上游精确调用契约、下游导出骨架与只读冻结边界，
 * 大幅压缩交给 TRAE Builder / SOLO 的上下文 Token 并防止顺手破坏调用方。
 */
export function compileContextCapsule(input: ContextCapsuleInput): ContextCapsuleResult {
  const opts: Required<ContextCapsuleOptions> = {
    ...DEFAULT_OPTIONS,
    ...input.options,
  };

  const fileByPath = new Map(input.files.map((file) => [file.path, file]));
  const parsedByPath = new Map(input.parsed.map((item) => [item.path, item]));
  const nodeByPath = new Map(
    input.graph.nodes
      .filter((node) => node.kind === 'file')
      .map((node) => [node.path, node]),
  );

  const targetFile = fileByPath.get(input.targetPath);
  const targetParsed = parsedByPath.get(input.targetPath);
  const targetNode = nodeByPath.get(input.targetPath);

  const fullRepoTokens = input.files.reduce(
    (sum, file) => sum + estimateTokens(`// ${file.path}\n${file.content}`),
    0,
  );

  const targetFindings = input.findings
    .filter((finding) => finding.file === input.targetPath)
    .sort((a, b) => a.line - b.line || a.ruleId.localeCompare(b.ruleId));

  const blast = targetNode
    ? computeBlastRadius(input.graph, input.files, input.targetPath, targetFindings[0] ?? null)
    : null;

  const targetNodeId = `file:${input.targetPath}`;

  // 上游直接调用方及其使用行
  const callerEdges = input.graph.edges
    .filter((edge) => edge.kind !== 'package' && edge.from.startsWith('file:') && edge.to === targetNodeId)
    .sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line);

  const callers: CapsuleCallerContract[] = [];
  const seenCallers = new Set<string>();
  for (const edge of callerEdges) {
    const callerPath = edge.from.replace(/^file:/, '');
    if (seenCallers.has(callerPath)) continue;
    seenCallers.add(callerPath);
    const symbols = [...edge.symbols].sort();
    callers.push({
      path: callerPath,
      line: edge.line,
      symbols,
      excerpts: extractCallerExcerpts(fileByPath.get(callerPath), edge.line, symbols),
    });
  }

  // 下游直接依赖文件的导出接口骨架
  const calleeEdges = input.graph.edges
    .filter((edge) => edge.kind !== 'package' && edge.to.startsWith('file:') && edge.from === targetNodeId)
    .sort((a, b) => a.to.localeCompare(b.to));

  const callees: CapsuleCalleeContract[] = [];
  const seenCallees = new Set<string>();
  for (const edge of calleeEdges) {
    const calleePath = edge.to.replace(/^file:/, '');
    if (seenCallees.has(calleePath)) continue;
    seenCallees.add(calleePath);
    const calleeNode = nodeByPath.get(calleePath);
    const calleeParsed = parsedByPath.get(calleePath);
    callees.push({
      path: calleePath,
      layer: calleeNode ? LAYER_LABEL[calleeNode.layer] : '未知层',
      exports: [...new Set((calleeParsed?.exports ?? []).map((exp) => exp.name))].sort(),
      routes: (calleeParsed?.routes ?? []).map((r) => `${r.method} ${r.path} (L${r.line})`),
    });
  }

  // 外部依赖包（仅列出目标文件直接引用的包）
  const directPkgNames = new Set(
    input.graph.edges
      .filter((edge) => edge.kind === 'package' && edge.from === targetNodeId)
      .map((edge) => edge.to.replace(/^pkg:/, '')),
  );
  const directDeps = input.dependencies
    .filter((dep) => directPkgNames.has(dep.name))
    .sort((a, b) => a.name.localeCompare(b.name));

  const frozenPaths = (blast?.frozenWhitelist ?? [])
    .map((item) => item.path)
    .filter((path) => path !== input.targetPath)
    .sort();

  const cycleBreaks = recommendCycleBreaks(input.graph).filter(
    (rec) => rec.fromPath === input.targetPath || rec.toPath === input.targetPath,
  );

  const lines: string[] = [
    `# TRAE 上下文手术包 · ${input.targetPath}`,
    '',
    `> 项目：${input.projectLabel} · 生成器：码镜 VibeLens（端侧确定性 AST 切片）`,
    '> 使用方式：将本文件直接粘贴给 TRAE Builder / SOLO，并在末尾写明你的需求（新增功能 / 重构 / 修复）。',
    '',
    '## 1. 目标模块档案',
    '',
    `- 文件路径：\`${input.targetPath}\``,
    `- 架构分层：${targetNode ? LAYER_LABEL[targetNode.layer] : '未知层'}（${targetNode?.layerReason ?? '未归类'}）`,
    `- 代码规模：${targetNode?.loc ?? 0} 行 · 扇入 ${targetNode?.fanIn ?? 0}（被引用） · 扇出 ${targetNode?.fanOut ?? 0}（依赖）`,
    `- 冲击指数：${blast ? `${blast.score} / 100（影响 ${blast.metrics.affectedFiles} 个文件）` : '0 / 100'}`,
  ];

  if (targetParsed && targetParsed.exports.length > 0) {
    const uniqueExports = [...new Set(targetParsed.exports.map((exp) => exp.name))].sort();
    lines.push(`- 导出符号：${uniqueExports.map((s) => `\`${s}\``).join('、')}`);
  }
  const targetRoutes = targetParsed?.routes ?? [];
  if (targetRoutes.length > 0) {
    lines.push(
      `- 注册路由：${targetRoutes.map((r) => `\`${r.method} ${r.path}\` (L${r.line})`).join('、')}`,
    );
  }
  const targetEndpoints = targetParsed?.endpoints ?? [];
  if (targetEndpoints.length > 0) {
    lines.push(
      `- 外部端点：${targetEndpoints.map((ep) => `\`${ep.method} ${ep.url}\` (L${ep.line})`).join('、')}`,
    );
  }
  if (directDeps.length > 0) {
    lines.push(
      `- 直接外部包：${directDeps.map((d) => `\`${d.name}@${d.version || 'latest'}\` (${d.ecosystem})`).join('、')}`,
    );
  }

  if (targetFindings.length > 0) {
    lines.push('', '### 当前静态规则发现', '');
    for (const finding of targetFindings) {
      lines.push(
        `- [${SEVERITY_LABEL[finding.severity]}] \`${finding.ruleId}\` (${finding.cwe}) L${finding.line}：${finding.title} — ${finding.suggestion}`,
      );
    }
  }

  if (opts.includeGuard) {
    lines.push('', '## 2. 修改边界与只读护栏', '');
    lines.push(`- 允许修改：\`${input.targetPath}\`（如需扩大范围，先说明原因并等待确认）。`);
    if (frozenPaths.length > 0) {
      lines.push(`- 冻结只读（禁止修改，共 ${frozenPaths.length} 个关联文件）：`);
      for (const path of frozenPaths.slice(0, 16)) {
        lines.push(`  - \`${path}\``);
      }
      if (frozenPaths.length > 16) {
        lines.push(`  - ……其余 ${frozenPaths.length - 16} 个关联文件同属只读边界`);
      }
    } else {
      lines.push('- 冻结只读：当前无传递调用方，保持既有导出签名兼容即可。');
    }
    if (cycleBreaks.length > 0) {
      const top = cycleBreaks[0];
      lines.push(
        `- 依赖环警告：本文件位于强连通分量内，优先拆环边为 \`${top.fromPath}:${top.line} -> ${top.toPath}\`（${top.reason}）。`,
      );
    }
  }

  if (opts.includeCallers && callers.length > 0) {
    lines.push('', `## 3. 上游调用契约（Who Calls This · ${callers.length} 个文件）`, '');
    lines.push('> 以下仅摘录调用方对本模块的导入与符号使用行，改动目标文件时不得破坏这些契约。', '');
    for (const caller of callers.slice(0, 10)) {
      const symText = caller.symbols.length > 0 ? `使用符号：${caller.symbols.join(', ')}` : '整文件/副作用导入';
      lines.push(`### \`${caller.path}\`（L${caller.line} · ${symText}）`);
      if (caller.excerpts.length > 0) {
        lines.push('```text');
        for (const row of caller.excerpts) {
          lines.push(`${String(row.line).padStart(4, ' ')} | ${row.text}`);
        }
        lines.push('```');
      }
      lines.push('');
    }
    if (callers.length > 10) {
      lines.push(`> 其余 ${callers.length - 10} 个上游调用方已省略摘录，均列于只读边界内。`, '');
    }
  }

  if (opts.includeCallees && callees.length > 0) {
    lines.push('', `## 4. 下游依赖接口骨架（What This Calls · ${callees.length} 个文件）`, '');
    for (const callee of callees.slice(0, 12)) {
      const exp = callee.exports.length > 0 ? callee.exports.slice(0, 10).join(', ') : '无显式导出符号';
      lines.push(`- \`${callee.path}\`（${callee.layer}）：导出 \`${exp}\``);
      if (callee.routes.length > 0) {
        lines.push(`  - 路由：${callee.routes.slice(0, 4).join(' · ')}`);
      }
    }
  }

  let truncatedSource = false;
  if (opts.includeSource && targetFile) {
    const rawLines = targetFile.content.split(/\r?\n/);
    const limit = Math.max(20, opts.maxSourceLines);
    const shownLines = rawLines.slice(0, limit);
    truncatedSource = rawLines.length > limit;
    lines.push('', `## 5. 目标文件源码（共 ${rawLines.length} 行）`, '');
    lines.push('```' + codeFenceLang(targetFile.language));
    shownLines.forEach((text, idx) => {
      lines.push(`${String(idx + 1).padStart(4, ' ')} | ${text}`);
    });
    if (truncatedSource) {
      lines.push(`... 已按上限截断，省略后 ${rawLines.length - limit} 行 ...`);
    }
    lines.push('```');
  }

  lines.push(
    '',
    '## 6. 任务指令模板（请在此处补充你的需求）',
    '',
    '- 需求目标：<在此填写你想让 TRAE 在目标文件内完成的新增、重构或修复任务>',
    '- 验收要求：保持上述上游调用契约兼容、不得触碰冻结文件、完成后列出改动摘要与自测步骤。',
  );

  const markdown = lines.join('\n');
  const capsuleTokens = estimateTokens(markdown);
  const savedTokens = Math.max(0, fullRepoTokens - capsuleTokens);
  const savedPercent =
    fullRepoTokens <= 0 ? 0 : Math.max(0, Math.min(99, Math.round((savedTokens / fullRepoTokens) * 100)));

  return {
    targetPath: input.targetPath,
    markdown,
    fullRepoTokens,
    capsuleTokens,
    savedTokens,
    savedPercent,
    callers,
    callees,
    frozenPaths,
    targetFindings,
    truncatedSource,
  };
}
