import { parseProjectSync } from './parseProject';
import type { ParseProgress, ParseRequest, ParseWorkerOutbound } from './workerProtocol';

interface WorkerScope {
  onmessage: ((event: MessageEvent<ParseRequest>) => void) | null;
  postMessage: (message: ParseWorkerOutbound) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data;
  if (!request || request.type !== 'parse') return;

  try {
    const project = parseProjectSync(request.files, (done, total) => {
      const progress: ParseProgress = { type: 'progress', jobId: request.jobId, done, total };
      scope.postMessage(progress);
    });
    scope.postMessage({ type: 'done', jobId: request.jobId, project });
  } catch (error) {
    scope.postMessage({
      type: 'error',
      jobId: request.jobId,
      message: error instanceof Error ? error.message : 'Worker 解析失败',
    });
  }
};
