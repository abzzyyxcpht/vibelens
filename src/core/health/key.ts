import type { SourceFile } from '../types';
import { fnv1a } from '../utils/hash';

/**
 * 项目指纹只由文件路径集合决定：修复内容后路径不变，仍能命中同一份健康快照。
 * 禁止使用时间戳或随机数参与，保证跨会话可复检。
 */
export function snapshotKey(files: SourceFile[]): string {
  const paths = files.map((file) => file.path).sort().join('\n');
  return `h-${fnv1a(paths)}`;
}
