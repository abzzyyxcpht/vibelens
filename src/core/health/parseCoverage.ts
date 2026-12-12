import type { ParseCoverage, ParsedFile, SourceFile } from '../types';

export function collectParseCoverage(files: SourceFile[], parsed: ParsedFile[]): ParseCoverage {
  const byPath = new Map(parsed.map(file => [file.path, file]));
  const result: ParseCoverage = { unavailable: [], recovered: [], textOnly: 0 };
  for (const source of files) {
    const file = byPath.get(source.path);
    if (file?.parseStatus === 'recovered') result.recovered.push(source.path);
    else if (!file || file.parseError || file.parseStatus === 'failed') result.unavailable.push(source.path);
    else if (file.parseStatus === 'text-only') result.textOnly++;
  }
  result.unavailable.sort();
  result.recovered.sort();
  return result;
}

export function incompleteParse(coverage: ParseCoverage | undefined, files: number): boolean {
  return !!coverage && (coverage.unavailable.length > 0 || coverage.recovered.length > 0 || (files > 0 && files === coverage.textOnly));
}

export function describeParseCoverage(coverage: ParseCoverage | undefined, files: number): string {
  if (!coverage) return '此快照未记录解析范围';
  const { unavailable, recovered, textOnly } = coverage;
  return [
    `专用解析无告警 ${files - unavailable.length - recovered.length - textOnly} 个`,
    ...(unavailable.length ? [`结构解析失败 ${unavailable.length} 个`] : []),
    ...(recovered.length ? [`部分结构可用 ${recovered.length} 个`] : []),
    ...(textOnly ? [`仅文本检查 ${textOnly} 个`] : []),
  ].join(' · ');
}
