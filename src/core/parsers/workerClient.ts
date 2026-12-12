import type { ParsedProject, SourceFile } from '../types';
import type { ParseRequest, ParseWorkerOutbound } from './workerProtocol';

interface PendingJob {
  resolve: (project: ParsedProject) => void;
  reject: (error: Error) => void;
  onProgress?: (done: number, total: number) => void;
}

let worker: Worker | null = null;
let sequence = 0;
const pending = new Map<string, PendingJob>();

function ensureWorker(): Worker {
  if (worker) return worker;
  // file:// pages have an opaque origin. Chromium can load the inline classic
  // worker there, while a blob module worker fails before any parsing starts.
  worker = import.meta.env?.MODE === 'standalone'
    ? new Worker(new URL('./parser.worker.ts', import.meta.url))
    : new Worker(new URL('./parser.worker.ts', import.meta.url), { type: 'module' });
  worker.addEventListener('message', (event: MessageEvent<ParseWorkerOutbound>) => {
    const message = event.data;
    if (!message) return;
    if (message.type === 'progress') {
      pending.get(message.jobId)?.onProgress?.(message.done, message.total);
      return;
    }
    if (message.type === 'done') {
      const job = pending.get(message.jobId);
      if (!job) return;
      pending.delete(message.jobId);
      job.resolve(message.project);
      return;
    }
    if (message.type === 'error') {
      const job = pending.get(message.jobId);
      if (!job) return;
      pending.delete(message.jobId);
      job.reject(new Error(message.message));
    }
  });
  worker.addEventListener('error', (event) => {
    const error = new Error(event.message || '解析 Worker 异常');
    for (const job of pending.values()) job.reject(error);
    pending.clear();
    worker?.terminate();
    worker = null;
  });
  return worker;
}

/** 主线程唯一入口：所有源码经 Worker 解析，主线程不 import Babel Parser。 */
export function parseFilesInWorker(
  files: SourceFile[],
  onProgress?: (done: number, total: number) => void,
): Promise<ParsedProject> {
  const target = ensureWorker();
  sequence += 1;
  const jobId = `parse-${sequence}`;
  return new Promise<ParsedProject>((resolve, reject) => {
    pending.set(jobId, { resolve, reject, onProgress });
    const request: ParseRequest = { type: 'parse', jobId, files };
    try {
      target.postMessage(request);
    } catch (error) {
      pending.delete(jobId);
      reject(error instanceof Error ? error : new Error('无法发送解析任务'));
    }
  });
}
