import {
  LocalPreviewSolverCancelledError,
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain/resolver/kernel';
import type {
  LocalPreviewSolverInputV1,
} from '@/modules/local-preview/domain/resolver/wire';

import {
  decodeWorkshopResolverWorkerResponseV2,
  encodeWorkshopResolverWorkerRequestV2,
} from './resolver-worker-protocol';
import {
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
} from './worker-exception';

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

export class WorkshopResolverSolveCancelledError
  extends LocalPreviewSolverCancelledError {
  constructor(options?: ErrorOptions) {
    super(options);
    this.name = 'WorkshopResolverSolveCancelledError';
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
    worker.removeEventListener('error', onWorkerError);
    worker.removeEventListener('messageerror', onWorkerMessageError);
    worker.terminate();
    worker = null;
  };

  const rejectPending = (reason: Error): void => {
    const active = pending;
    pending = null;
    active?.reject(reason);
  };

  const failWorker = (
    stage: ConstructorParameters<typeof LocalPreviewSolverFailureError>[0],
    cause?: unknown,
  ): void => {
    rejectPending(new LocalPreviewSolverFailureError(stage, cause === undefined ? undefined : { cause }));
    detachAndTerminateWorker();
  };

  const onWorkerError = (event: Event): void => {
    const { stage, cause } = readWorkshopWorkerErrorEvent(event);
    failWorker(stage, cause);
  };
  const onWorkerMessageError = (): void => failWorker('worker-communication');

  const onMessage = (event: MessageEvent<unknown>): void => {
    let response;
    try {
      response = decodeWorkshopResolverWorkerResponseV2(event.data);
    } catch (error) {
      failWorker('worker-communication', error);
      return;
    }
    if (!pending || response.requestId !== pending.requestId) return;
    const active = pending;
    pending = null;
    if (response.kind === 'error') {
      active.reject(new LocalPreviewSolverFailureError(response.stage, response.exception === undefined
        ? undefined
        : { cause: restoreWorkshopWorkerException(response.exception) }));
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
    created.addEventListener('error', onWorkerError);
    created.addEventListener('messageerror', onWorkerMessageError);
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
      if (disposed) {
        return Promise.reject(
          new LocalPreviewSolverFailureError('worker-communication'),
        );
      }
      cancelCurrent();
      let activeWorker: WorkshopResolverWorkerLike;
      try {
        activeWorker = ensureWorker();
      } catch (error) {
        return Promise.reject(new LocalPreviewSolverFailureError(
          'worker-construction',
          { cause: error },
        ));
      }
      nextRequestId = nextRequestId === Number.MAX_SAFE_INTEGER
        ? 1
        : nextRequestId + 1;
      return new Promise((resolve, reject) => {
        pending = Object.freeze({ requestId: nextRequestId, resolve, reject });
        try {
          activeWorker.postMessage(encodeWorkshopResolverWorkerRequestV2({
            kind: 'solve',
            requestId: nextRequestId,
            input,
          }));
        } catch (error) {
          rejectPending(new LocalPreviewSolverFailureError(
            'worker-communication',
            { cause: error },
          ));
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
