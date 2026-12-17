import { redact } from '../audit/helpers';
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

export type CapsuleTargetFormat = 'trae' | 'claude' | 'codex';

export interface CapsuleTokenBreakdown {
  source: number;
  callers: number;
  callees: number;
  guard: number;
}

export interface ContextCapsuleOptions {
  includeSource: boolean;
  includeCallers: boolean;
  includeCallees: boolean;
  includeGuard: boolean;
  maxSourceLines?: number;
  targetFormat?: CapsuleTargetFormat;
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
  targetFormat: CapsuleTargetFormat;
  markdown: string;
  fullRepoTokens: number;
  capsuleTokens: number;
  savedTokens: number;
  savedPercent: number;
  tokenBreakdown: CapsuleTokenBreakdown;
  callers: CapsuleCallerContract[];
  callees: CapsuleCalleeContract[];
  frozenPaths: string[];
  targetFindings: Finding[];
  truncatedSource: boolean;
}

export type ContextCapsule = ContextCapsuleResult;

const DEFAULT_OPTIONS: Required<ContextCapsuleOptions> = {
  includeSource: true,
  includeCallers: true,
  includeCallees: true,
  includeGuard: true,
  maxSourceLines: 220,
  targetFormat: 'trae',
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

function collectSecretLiterals(findings: Finding[]): string[] {
  const literals = new Set<string>();
  for (const finding of findings) {
    const literal = finding.scope.literal;
    if (typeof literal === 'string' && literal.trim().length >= 4) {
      literals.add(literal);
    }
  }
  return [...literals].sort((a, b) => b.length - a.length || a.localeCompare(b));
}

function redactSecrets(text: string, secrets: string[]): string {
  let safe = text;
  for (const secret of secrets) {
    if (safe.includes(secret)) {
      safe = redact(safe, secret);
    }
  }
  return safe;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

interface CapsuleSourceSlice {
  lang: string;
  totalLines: number;
  shownLines: string[];
  truncated: boolean;
  omittedCount: number;
}

interface CapsuleRenderContext {
  projectLabel: string;
  targetPath: string;
  layerLabel: string;
  layerReason: string;
  loc: number;
  fanIn: number;
  fanOut: number;
  blastScore: number;
  affectedFiles: number;
  uniqueExports: string[];
  targetRoutes: { method: string; path: string; line: number }[];
  targetEndpoints: { method: string; url: string; line: number }[];
  directDeps: DependencyRef[];
  targetFindings: Finding[];
  callers: CapsuleCallerContract[];
  callees: CapsuleCalleeContract[];
  frozenPaths: string[];
  cycleBreak: ReturnType<typeof recommendCycleBreaks>[number] | null;
  sourceSlice: CapsuleSourceSlice | null;
  secrets: string[];
  opts: Required<ContextCapsuleOptions>;
}

interface RenderedCapsuleSections {
  header: string;
  guard: string;
  callers: string;
  callees: string;
  source: string;
  footer: string;
}

function renderTraeSections(ctx: CapsuleRenderContext): RenderedCapsuleSections {
  const headerLines: string[] = [
    `# TRAE 上下文手术包 · ${ctx.targetPath}`,
    '',
    `> 项目：${ctx.projectLabel} · 生成器：码镜 VibeLens（端侧确定性 AST 切片）`,
    '> 使用方式：将本文件直接粘贴给 TRAE Builder / SOLO，并在末尾写明你的需求（新增功能 / 重构 / 修复）。',
    '',
    '## 1. 目标模块档案',
    '',
    `- 文件路径：\`${ctx.targetPath}\``,
    `- 架构分层：${ctx.layerLabel}（${ctx.layerReason}）`,
    `- 代码规模：${ctx.loc} 行 · 扇入 ${ctx.fanIn}（被引用） · 扇出 ${ctx.fanOut}（依赖）`,
    `- 冲击指数：${ctx.blastScore} / 100（影响 ${ctx.affectedFiles} 个文件）`,
  ];

  if (ctx.uniqueExports.length > 0) {
    headerLines.push(`- 导出符号：${ctx.uniqueExports.map((s) => `\`${s}\``).join('、')}`);
  }
  if (ctx.targetRoutes.length > 0) {
    headerLines.push(
      `- 注册路由：${ctx.targetRoutes.map((r) => `\`${r.method} ${r.path}\` (L${r.line})`).join('、')}`,
    );
  }
  if (ctx.targetEndpoints.length > 0) {
    headerLines.push(
      `- 外部端点：${ctx.targetEndpoints.map((ep) => `\`${ep.method} ${ep.url}\` (L${ep.line})`).join('、')}`,
    );
  }
  if (ctx.directDeps.length > 0) {
    headerLines.push(
      `- 直接外部包：${ctx.directDeps.map((d) => `\`${d.name}@${d.version || 'latest'}\` (${d.ecosystem})`).join('、')}`,
    );
  }

  if (ctx.targetFindings.length > 0) {
    headerLines.push('', '### 当前静态规则发现', '');
    for (const finding of ctx.targetFindings) {
      headerLines.push(
        `- [${SEVERITY_LABEL[finding.severity]}] \`${finding.ruleId}\` (${finding.cwe}) L${finding.line}：${finding.title} — ${finding.suggestion}`,
      );
    }
  }

  let guard = '';
  if (ctx.opts.includeGuard) {
    const guardLines: string[] = [
      '## 2. 修改边界与只读护栏',
      '',
      `- 允许修改：\`${ctx.targetPath}\`（如需扩大范围，先说明原因并等待确认）。`,
    ];
    if (ctx.frozenPaths.length > 0) {
      guardLines.push(`- 冻结只读（禁止修改，共 ${ctx.frozenPaths.length} 个关联文件）：`);
      for (const path of ctx.frozenPaths.slice(0, 16)) {
        guardLines.push(`  - \`${path}\``);
      }
      if (ctx.frozenPaths.length > 16) {
        guardLines.push(`  - ……其余 ${ctx.frozenPaths.length - 16} 个关联文件同属只读边界`);
      }
    } else {
      guardLines.push('- 冻结只读：当前无传递调用方，保持既有导出签名兼容即可。');
    }
    if (ctx.cycleBreak) {
      guardLines.push(
        `- 依赖环警告：本文件位于强连通分量内，优先拆环边为 \`${ctx.cycleBreak.fromPath}:${ctx.cycleBreak.line} -> ${ctx.cycleBreak.toPath}\`（${ctx.cycleBreak.reason}）。`,
      );
    }
    guard = guardLines.join('\n');
  }

  let callers = '';
  if (ctx.opts.includeCallers && ctx.callers.length > 0) {
    const callerLines: string[] = [
      `## 3. 上游调用契约（Who Calls This · ${ctx.callers.length} 个文件）`,
      '',
      '> 以下仅摘录调用方对本模块的导入与符号使用行，改动目标文件时不得破坏这些契约。',
      '',
    ];
    for (const caller of ctx.callers.slice(0, 10)) {
      const symText = caller.symbols.length > 0 ? `使用符号：${caller.symbols.join(', ')}` : '整文件/副作用导入';
      callerLines.push(`### \`${caller.path}\`（L${caller.line} · ${symText}）`);
      if (caller.excerpts.length > 0) {
        callerLines.push('```text');
        for (const row of caller.excerpts) {
          callerLines.push(`${String(row.line).padStart(4, ' ')} | ${row.text}`);
        }
        callerLines.push('```');
      }
      callerLines.push('');
    }
    if (ctx.callers.length > 10) {
      callerLines.push(`> 其余 ${ctx.callers.length - 10} 个上游调用方已省略摘录，均列于只读边界内。`);
    }
    callers = callerLines.join('\n').trimEnd();
  }

  let callees = '';
  if (ctx.opts.includeCallees && ctx.callees.length > 0) {
    const calleeLines: string[] = [
      `## 4. 下游依赖接口骨架（What This Calls · ${ctx.callees.length} 个文件）`,
      '',
    ];
    for (const callee of ctx.callees.slice(0, 12)) {
      const exp = callee.exports.length > 0 ? callee.exports.slice(0, 10).join(', ') : '无显式导出符号';
      calleeLines.push(`- \`${callee.path}\`（${callee.layer}）：导出 \`${exp}\``);
      if (callee.routes.length > 0) {
        calleeLines.push(`  - 路由：${callee.routes.slice(0, 4).join(' · ')}`);
      }
    }
    callees = calleeLines.join('\n');
  }

  let source = '';
  if (ctx.opts.includeSource && ctx.sourceSlice) {
    const slice = ctx.sourceSlice;
    const sourceLines: string[] = [
      `## 5. 目标文件源码（共 ${slice.totalLines} 行）`,
      '',
      '```' + slice.lang,
    ];
    slice.shownLines.forEach((text, idx) => {
      sourceLines.push(`${String(idx + 1).padStart(4, ' ')} | ${text}`);
    });
    if (slice.truncated) {
      sourceLines.push(`... 已按上限截断，省略后 ${slice.omittedCount} 行 ...`);
    }
    sourceLines.push('```');
    source = sourceLines.join('\n');
  }

  const footer = [
    '## 6. 任务指令模板（请在此处补充你的需求）',
    '',
    '- 需求目标：<在此填写你想让 TRAE 在目标文件内完成的新增、重构或修复任务>',
    '- 验收要求：保持上述上游调用契约兼容、不得触碰冻结文件、完成后列出改动摘要与自测步骤。',
  ].join('\n');

  return {
    header: headerLines.join('\n'),
    guard,
    callers,
    callees,
    source,
    footer,
  };
}

function renderClaudeSections(ctx: CapsuleRenderContext): RenderedCapsuleSections {
  const esc = (value: string): string => escapeXmlText(redactSecrets(value, ctx.secrets));
  const headerLines: string[] = [
    `<vibelens_context target="${escapeXmlAttr(ctx.targetPath)}" project="${escapeXmlAttr(ctx.projectLabel)}" generator="VibeLens-AST-Slicer" format="claude">`,
    '<module_profile>',
    `path: ${esc(ctx.targetPath)}`,
    `layer: ${esc(ctx.layerLabel)} (${esc(ctx.layerReason)})`,
    `metrics: loc=${ctx.loc}, fan_in=${ctx.fanIn}, fan_out=${ctx.fanOut}, blast_score=${ctx.blastScore}/100, affected_files=${ctx.affectedFiles}`,
  ];

  if (ctx.uniqueExports.length > 0) {
    headerLines.push(`exports: ${ctx.uniqueExports.map(esc).join(', ')}`);
  }
  if (ctx.targetRoutes.length > 0) {
    headerLines.push(`routes: ${ctx.targetRoutes.map((r) => esc(`${r.method} ${r.path} (L${r.line})`)).join('; ')}`);
  }
  if (ctx.targetEndpoints.length > 0) {
    headerLines.push(
      `endpoints: ${ctx.targetEndpoints.map((ep) => esc(`${ep.method} ${ep.url} (L${ep.line})`)).join('; ')}`,
    );
  }
  if (ctx.directDeps.length > 0) {
    headerLines.push(
      `direct_packages: ${ctx.directDeps.map((d) => esc(`${d.name}@${d.version || 'latest'} (${d.ecosystem})`)).join(', ')}`,
    );
  }
  headerLines.push('</module_profile>');

  if (ctx.targetFindings.length > 0) {
    headerLines.push('', `<static_findings count="${ctx.targetFindings.length}">`);
    for (const finding of ctx.targetFindings) {
      headerLines.push(
        `- [${SEVERITY_LABEL[finding.severity]}] ${esc(finding.ruleId)} (${esc(finding.cwe)}) L${finding.line}: ${esc(finding.title)} — ${esc(finding.suggestion)}`,
      );
    }
    headerLines.push('</static_findings>');
  }

  let guard = '';
  if (ctx.opts.includeGuard) {
    const guardLines: string[] = [
      '<frozen_guardrails>',
      'allowed_edit:',
      `- ${esc(ctx.targetPath)}`,
    ];
    if (ctx.frozenPaths.length > 0) {
      guardLines.push(`readonly_frozen (count=${ctx.frozenPaths.length}):`);
      for (const path of ctx.frozenPaths.slice(0, 16)) {
        guardLines.push(`- ${esc(path)}`);
      }
      if (ctx.frozenPaths.length > 16) {
        guardLines.push(`- ... (${ctx.frozenPaths.length - 16} additional readonly files)`);
      }
    } else {
      guardLines.push('readonly_frozen (count=0): none — preserve existing exported signatures');
    }
    if (ctx.cycleBreak) {
      guardLines.push(
        `cycle_break_hint: ${esc(ctx.cycleBreak.fromPath)}:${ctx.cycleBreak.line} -> ${esc(ctx.cycleBreak.toPath)} (${esc(ctx.cycleBreak.reason)})`,
      );
    }
    guardLines.push('</frozen_guardrails>');
    guard = guardLines.join('\n');
  }

  let callers = '';
  if (ctx.opts.includeCallers && ctx.callers.length > 0) {
    const callerLines: string[] = [`<caller_contracts count="${ctx.callers.length}">`];
    for (const caller of ctx.callers.slice(0, 10)) {
      const syms = caller.symbols.length > 0 ? caller.symbols.join(', ') : '*';
      callerLines.push(
        `<caller path="${escapeXmlAttr(caller.path)}" import_line="${caller.line}" symbols="${escapeXmlAttr(syms)}">`,
      );
      if (caller.excerpts.length > 0) {
        callerLines.push('```text');
        for (const row of caller.excerpts) {
          callerLines.push(`${String(row.line).padStart(4, ' ')} | ${esc(row.text)}`);
        }
        callerLines.push('```');
      }
      callerLines.push('</caller>');
    }
    if (ctx.callers.length > 10) {
      callerLines.push(`<!-- omitted ${ctx.callers.length - 10} additional callers; all listed in frozen_guardrails -->`);
    }
    callerLines.push('</caller_contracts>');
    callers = callerLines.join('\n');
  }

  let callees = '';
  if (ctx.opts.includeCallees && ctx.callees.length > 0) {
    const calleeLines: string[] = [`<callee_exports count="${ctx.callees.length}">`];
    for (const callee of ctx.callees.slice(0, 12)) {
      const exp = callee.exports.length > 0 ? callee.exports.slice(0, 10).join(', ') : 'none';
      const routeSuffix =
        callee.routes.length > 0 ? ` | routes=[${esc(callee.routes.slice(0, 4).join('; '))}]` : '';
      calleeLines.push(`- ${esc(callee.path)} [${esc(callee.layer)}]: exports=[${esc(exp)}]${routeSuffix}`);
    }
    calleeLines.push('</callee_exports>');
    callees = calleeLines.join('\n');
  }

  let source = '';
  if (ctx.opts.includeSource && ctx.sourceSlice) {
    const slice = ctx.sourceSlice;
    const sourceLines: string[] = [
      `<target_source path="${escapeXmlAttr(ctx.targetPath)}" language="${escapeXmlAttr(slice.lang)}" total_lines="${slice.totalLines}" truncated="${String(slice.truncated)}">`,
      '```' + slice.lang,
    ];
    slice.shownLines.forEach((text, idx) => {
      sourceLines.push(`${String(idx + 1).padStart(4, ' ')} | ${esc(text)}`);
    });
    if (slice.truncated) {
      sourceLines.push(`... truncated after line ${slice.shownLines.length} (${slice.omittedCount} lines omitted) ...`);
    }
    sourceLines.push('```', '</target_source>');
    source = sourceLines.join('\n');
  }

  const footer = [
    '<execution_protocol>',
    '1. Modify only files listed under allowed_edit inside <frozen_guardrails>; never touch readonly_frozen files without explicit user confirmation.',
    '2. Keep all imported symbols and call sites in <caller_contracts> backward compatible.',
    '3. Keep edits minimal and surgical; address relevant <static_findings> without unrelated refactoring.',
    '4. Report modified lines, contract checks, and verification commands after completing the change.',
    '</execution_protocol>',
    '',
    '<task_request>',
    '<!-- Describe the requested feature, refactor, or bugfix for the target module -->',
    '</task_request>',
    '</vibelens_context>',
  ].join('\n');

  return {
    header: headerLines.join('\n'),
    guard,
    callers,
    callees,
    source,
    footer,
  };
}

function renderCodexSections(ctx: CapsuleRenderContext): RenderedCapsuleSections {
  const headerLines: string[] = [
    `# Codex / Kimi Surgical Context · ${ctx.targetPath}`,
    '',
    `- PROJECT: ${ctx.projectLabel}`,
    `- TARGET_FILE: \`${ctx.targetPath}\``,
    `- LAYER: ${ctx.layerLabel} (${ctx.layerReason})`,
    `- METRICS: LOC=${ctx.loc} | FAN_IN=${ctx.fanIn} | FAN_OUT=${ctx.fanOut} | BLAST=${ctx.blastScore}/100 (affected=${ctx.affectedFiles})`,
  ];

  if (ctx.uniqueExports.length > 0) {
    headerLines.push(`- EXPORTS: ${ctx.uniqueExports.map((s) => `\`${s}\``).join(', ')}`);
  }
  if (ctx.targetRoutes.length > 0) {
    headerLines.push(`- ROUTES: ${ctx.targetRoutes.map((r) => `\`${r.method} ${r.path}\` (L${r.line})`).join(', ')}`);
  }
  if (ctx.targetEndpoints.length > 0) {
    headerLines.push(
      `- ENDPOINTS: ${ctx.targetEndpoints.map((ep) => `\`${ep.method} ${ep.url}\` (L${ep.line})`).join(', ')}`,
    );
  }
  if (ctx.directDeps.length > 0) {
    headerLines.push(
      `- DIRECT_PACKAGES: ${ctx.directDeps.map((d) => `\`${d.name}@${d.version || 'latest'}\` (${d.ecosystem})`).join(', ')}`,
    );
  }

  if (ctx.targetFindings.length > 0) {
    headerLines.push('', '## STATIC_FINDINGS', '');
    for (const finding of ctx.targetFindings) {
      headerLines.push(
        `- [${SEVERITY_LABEL[finding.severity]}] \`${finding.ruleId}\` (${finding.cwe}) L${finding.line}: ${finding.title} -> ${finding.suggestion}`,
      );
    }
  }

  let guard = '';
  if (ctx.opts.includeGuard) {
    const guardLines: string[] = [
      '## EDIT_BOUNDARY',
      '',
      '### ALLOWED_EDIT_FILES',
      `- \`${ctx.targetPath}\``,
      '',
      `### READONLY_FROZEN_FILES (${ctx.frozenPaths.length})`,
    ];
    if (ctx.frozenPaths.length > 0) {
      for (const path of ctx.frozenPaths.slice(0, 16)) {
        guardLines.push(`- \`${path}\``);
      }
      if (ctx.frozenPaths.length > 16) {
        guardLines.push(`- ... (${ctx.frozenPaths.length - 16} more readonly files)`);
      }
    } else {
      guardLines.push('- (none — preserve existing exported signatures)');
    }
    if (ctx.cycleBreak) {
      guardLines.push(
        '',
        `- CYCLE_BREAK_PRIORITY: \`${ctx.cycleBreak.fromPath}:${ctx.cycleBreak.line} -> ${ctx.cycleBreak.toPath}\` (${ctx.cycleBreak.reason})`,
      );
    }
    guard = guardLines.join('\n');
  }

  let callers = '';
  if (ctx.opts.includeCallers && ctx.callers.length > 0) {
    const callerLines: string[] = [
      `## UPSTREAM_CALLER_CONTRACTS (${ctx.callers.length})`,
      '',
      '> Preserve all imported symbols and call-site usages below.',
      '',
    ];
    for (const caller of ctx.callers.slice(0, 10)) {
      const symText = caller.symbols.length > 0 ? caller.symbols.join(', ') : 'side-effect/full import';
      callerLines.push(`### \`${caller.path}\` (L${caller.line} | symbols: ${symText})`);
      if (caller.excerpts.length > 0) {
        callerLines.push('```text');
        for (const row of caller.excerpts) {
          callerLines.push(`${String(row.line).padStart(4, ' ')} | ${row.text}`);
        }
        callerLines.push('```');
      }
      callerLines.push('');
    }
    if (ctx.callers.length > 10) {
      callerLines.push(`> Omitted ${ctx.callers.length - 10} additional upstream callers (all listed in READONLY_FROZEN_FILES).`);
    }
    callers = callerLines.join('\n').trimEnd();
  }

  let callees = '';
  if (ctx.opts.includeCallees && ctx.callees.length > 0) {
    const calleeLines: string[] = [`## DOWNSTREAM_CALLEE_EXPORTS (${ctx.callees.length})`, ''];
    for (const callee of ctx.callees.slice(0, 12)) {
      const exp = callee.exports.length > 0 ? callee.exports.slice(0, 10).join(', ') : 'none';
      const routeSuffix = callee.routes.length > 0 ? ` | routes: ${callee.routes.slice(0, 4).join(' ; ')}` : '';
      calleeLines.push(`- \`${callee.path}\` (${callee.layer}): exports \`${exp}\`${routeSuffix}`);
    }
    callees = calleeLines.join('\n');
  }

  let source = '';
  if (ctx.opts.includeSource && ctx.sourceSlice) {
    const slice = ctx.sourceSlice;
    const sourceLines: string[] = [
      `## TARGET_SOURCE (${slice.totalLines} lines)`,
      '',
      '```' + slice.lang,
    ];
    slice.shownLines.forEach((text, idx) => {
      sourceLines.push(`${String(idx + 1).padStart(4, ' ')} | ${text}`);
    });
    if (slice.truncated) {
      sourceLines.push(`... truncated after line ${slice.shownLines.length} (${slice.omittedCount} lines omitted) ...`);
    }
    sourceLines.push('```');
    source = sourceLines.join('\n');
  }

  const footer = [
    '## VERIFY_CHECKLIST',
    '',
    '- [ ] Patch touches ONLY files in `ALLOWED_EDIT_FILES`; `git diff` on `READONLY_FROZEN_FILES` is empty.',
    '- [ ] All imports and symbol contracts in `UPSTREAM_CALLER_CONTRACTS` remain compatible.',
    '- [ ] Type check, build, and relevant unit tests pass with exit code 0.',
    '- [ ] No raw secrets introduced, no unrelated formatting churn, no unrequested packages.',
    '',
    '## TASK_BRIEF',
    '',
    '- OBJECTIVE: <Specify the exact fix, refactor, or feature to apply to the target file>',
  ].join('\n');

  return {
    header: headerLines.join('\n'),
    guard,
    callers,
    callees,
    source,
    footer,
  };
}

/**
 * 为任意选定文件编译多端 AI 上下文手术包（TRAE SOLO / Claude Code / Codex · Kimi）：
 * 即使零缺陷也可使用，只携带脱敏后的目标源码、上游精确调用契约、下游导出骨架与只读冻结边界，
 * 量化四大上下文切片 Token 构成并防止顺手破坏调用方。
 */
export function compileContextCapsule(input: ContextCapsuleInput): ContextCapsuleResult {
  const opts: Required<ContextCapsuleOptions> = {
    ...DEFAULT_OPTIONS,
    ...input.options,
  };
  const targetFormat: CapsuleTargetFormat = opts.targetFormat;
  const secrets = collectSecretLiterals(input.findings);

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

  // 上游直接调用方及其使用行（对摘录行执行字面量密钥脱敏）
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
    const excerpts = extractCallerExcerpts(fileByPath.get(callerPath), edge.line, symbols).map((row) => ({
      line: row.line,
      text: redactSecrets(row.text, secrets),
    }));
    callers.push({
      path: callerPath,
      line: edge.line,
      symbols,
      excerpts,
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

  let truncatedSource = false;
  let sourceSlice: CapsuleSourceSlice | null = null;
  if (opts.includeSource && targetFile) {
    const rawLines = targetFile.content.split(/\r?\n/);
    const limit = Math.max(20, opts.maxSourceLines);
    const shownLines = rawLines.slice(0, limit).map((line) => redactSecrets(line, secrets));
    truncatedSource = rawLines.length > limit;
    sourceSlice = {
      lang: codeFenceLang(targetFile.language),
      totalLines: rawLines.length,
      shownLines,
      truncated: truncatedSource,
      omittedCount: Math.max(0, rawLines.length - limit),
    };
  }

  const renderCtx: CapsuleRenderContext = {
    projectLabel: input.projectLabel,
    targetPath: input.targetPath,
    layerLabel: targetNode ? LAYER_LABEL[targetNode.layer] : '未知层',
    layerReason: targetNode?.layerReason ?? '未归类',
    loc: targetNode?.loc ?? 0,
    fanIn: targetNode?.fanIn ?? 0,
    fanOut: targetNode?.fanOut ?? 0,
    blastScore: blast?.score ?? 0,
    affectedFiles: blast?.metrics.affectedFiles ?? 0,
    uniqueExports: targetParsed ? [...new Set(targetParsed.exports.map((exp) => exp.name))].sort() : [],
    targetRoutes: targetParsed?.routes ?? [],
    targetEndpoints: targetParsed?.endpoints ?? [],
    directDeps,
    targetFindings,
    callers,
    callees,
    frozenPaths,
    cycleBreak: cycleBreaks[0] ?? null,
    sourceSlice,
    secrets,
    opts,
  };

  const rawSections =
    targetFormat === 'claude'
      ? renderClaudeSections(renderCtx)
      : targetFormat === 'codex'
        ? renderCodexSections(renderCtx)
        : renderTraeSections(renderCtx);

  const sections: RenderedCapsuleSections = {
    header: redactSecrets(rawSections.header, secrets),
    guard: redactSecrets(rawSections.guard, secrets),
    callers: redactSecrets(rawSections.callers, secrets),
    callees: redactSecrets(rawSections.callees, secrets),
    source: redactSecrets(rawSections.source, secrets),
    footer: redactSecrets(rawSections.footer, secrets),
  };

  const tokenBreakdown: CapsuleTokenBreakdown = {
    source: sections.source ? estimateTokens(sections.source) : 0,
    callers: sections.callers ? estimateTokens(sections.callers) : 0,
    callees: sections.callees ? estimateTokens(sections.callees) : 0,
    guard: sections.guard ? estimateTokens(sections.guard) : 0,
  };

  const markdown = [
    sections.header,
    sections.guard,
    sections.callers,
    sections.callees,
    sections.source,
    sections.footer,
  ]
    .filter(Boolean)
    .join('\n\n');

  const capsuleTokens = estimateTokens(markdown);
  const savedTokens = Math.max(0, fullRepoTokens - capsuleTokens);
  const savedPercent =
    fullRepoTokens <= 0 ? 0 : Math.max(0, Math.min(99, Math.round((savedTokens / fullRepoTokens) * 100)));

  return {
    targetPath: input.targetPath,
    targetFormat,
    markdown,
    fullRepoTokens,
    capsuleTokens,
    savedTokens,
    savedPercent,
    tokenBreakdown,
    callers,
    callees,
    frozenPaths,
    targetFindings,
    truncatedSource,
  };
}
