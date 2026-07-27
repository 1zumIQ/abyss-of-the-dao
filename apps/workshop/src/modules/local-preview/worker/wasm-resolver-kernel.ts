import type {
  LocalPreviewSolverInputV1,
  LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain';

import {
  decodeWorkshopResolverWorkerResponseV1,
  encodeWorkshopResolverWorkerRequestV1,
} from './resolver-worker-protocol';

type ResolverWorkerMessageListener = (event: MessageEvent<unknown>) => void;
type ResolverWorkerErrorListener = (event: Event) => void;

export type WorkshopResolverWorkerLike = Readonly<{
  addEventListener(
    type: 'message',
    listener: ResolverWorkerMessageListener,
  ): void;
  addEventListener(
    type: 'error' | 'messageerror',
    listener: ResolverWorkerErrorListener,
  ): void;
  removeEventListener(
    type: 'message',
    listener: ResolverWorkerMessageListener,
  ): void;
  removeEventListener(
    type: 'error' | 'messageerror',
    listener: ResolverWorkerErrorListener,
  ): void;
  postMessage(message: unknown): void;
  terminate(): void;
}>;

export class WorkshopResolverSolveCancelledError extends Error {
  readonly code = 'WORKSHOP_RESOLVER_SOLVE_CANCELLED' as const;

  constructor() {
    super('Workshop resolver solve was superseded');
    this.name = 'WorkshopResolverSolveCancelledError';
  }
}

export class WorkshopResolverWorkerError extends Error {
  readonly code = 'WORKSHOP_RESOLVER_WORKER_FAILED' as const;

  constructor() {
    super('Workshop resolver Worker failed');
    this.name = 'WorkshopResolverWorkerError';
  }
}

type PendingSolve = Readonly<{
  requestId: number;
  resolve(output: unknown): void;
  reject(reason: Error): void;
}>;

export function createTerminableLocalPreviewSolverKernelV1(options: Readonly<{
  workerFactory: () => WorkshopResolverWorkerLike;
}>): LocalPreviewSolverKernelV1 {
  let worker: WorkshopResolverWorkerLike | null = null;
  let pending: PendingSolve | null = null;
  let disposed = false;
  let nextRequestId = 0;
  let memoryByteLength: number | null = null;

  const detachAndTerminateWorker = (): void => {
    if (!worker) return;
    worker.removeEventListener('message', onMessage);
    worker.removeEventListener('error', onWorkerFailure);
    worker.removeEventListener('messageerror', onWorkerFailure);
    worker.terminate();
    worker = null;
  };

  const rejectPending = (reason: Error): void => {
    const active = pending;
    pending = null;
    active?.reject(reason);
  };

  const onWorkerFailure = (): void => {
    rejectPending(new WorkshopResolverWorkerError());
    detachAndTerminateWorker();
  };

  const onMessage = (event: MessageEvent<unknown>): void => {
    let response;
    try {
      response = decodeWorkshopResolverWorkerResponseV1(event.data);
    } catch {
      onWorkerFailure();
      return;
    }
    if (!pending || response.requestId !== pending.requestId) return;
    const active = pending;
    pending = null;
    if (response.kind === 'error') {
      active.reject(new WorkshopResolverWorkerError());
      detachAndTerminateWorker();
      return;
    }
    memoryByteLength = response.memoryByteLength;
    active.resolve(response.output);
  };

  const ensureWorker = (): WorkshopResolverWorkerLike => {
    if (worker) return worker;
    const created = options.workerFactory();
    created.addEventListener('message', onMessage);
    created.addEventListener('error', onWorkerFailure);
    created.addEventListener('messageerror', onWorkerFailure);
    worker = created;
    return created;
  };

  const cancelCurrent = (): void => {
    if (!pending) return;
    rejectPending(new WorkshopResolverSolveCancelledError());
    detachAndTerminateWorker();
  };

  return Object.freeze({
    solve(input: LocalPreviewSolverInputV1): Promise<unknown> {
      if (disposed) return Promise.reject(new WorkshopResolverWorkerError());
      cancelCurrent();
      const activeWorker = ensureWorker();
      nextRequestId = nextRequestId === Number.MAX_SAFE_INTEGER
        ? 1
        : nextRequestId + 1;
      return new Promise((resolve, reject) => {
        pending = Object.freeze({ requestId: nextRequestId, resolve, reject });
        try {
          activeWorker.postMessage(encodeWorkshopResolverWorkerRequestV1({
            kind: 'solve',
            requestId: nextRequestId,
            input,
          }));
        } catch {
          rejectPending(new WorkshopResolverWorkerError());
          detachAndTerminateWorker();
        }
      });
    },
    memoryByteLength: () => memoryByteLength,
    cancelCurrent,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelCurrent();
      detachAndTerminateWorker();
    },
  });
}

export const browserLocalPreviewSolverKernelV1 =
  createTerminableLocalPreviewSolverKernelV1({
    workerFactory: () => new Worker(
      new URL('./resolver.worker.ts', import.meta.url),
      { name: 'workshop-preview-resolver', type: 'module' },
    ),
  });
