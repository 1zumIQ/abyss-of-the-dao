import {
  asLocalPreviewSolverFailureError,
  LocalPreviewSolverFailureError,
} from '@daoyuan/previewer/domain/resolver/kernel';
import {
  decodeWorkshopResolverWorkerRequest,
  encodeWorkshopResolverWorkerResponse,
  readWorkshopResolverWorkerRequestId,
} from './resolver-worker-protocol';
import type { createDirectBrowserLocalPreviewSolverKernelV1 } from './direct-wasm-resolver-kernel';
import { projectWorkshopWorkerException } from './worker-exception';

type ResolverWorkerMessageListener = (event: MessageEvent<unknown>) => void;

export type WorkshopResolverWorkerHost = Readonly<{
  addEventListener(type: 'message', listener: ResolverWorkerMessageListener): void;
  removeEventListener(type: 'message', listener: ResolverWorkerMessageListener): void;
  postMessage(message: unknown): void;
  /** Raises an uncaught error, which the owner observes as a Worker `error` event. */
  reportError(error: unknown): void;
}>;

export function attachWorkshopResolverWorker(
  host: WorkshopResolverWorkerHost,
  kernel: Pick<ReturnType<typeof createDirectBrowserLocalPreviewSolverKernelV1>, 'solveJson'>,
): () => void {
  const replyWithFailure = (requestId: number, failure: LocalPreviewSolverFailureError): void => {
    host.postMessage(encodeWorkshopResolverWorkerResponse({
      kind: 'error',
      requestId,
      stage: failure.stage,
      exception: projectWorkshopWorkerException(failure),
    }));
  };
  const onMessage = (event: MessageEvent<unknown>): void => {
    let request;
    try {
      request = decodeWorkshopResolverWorkerRequest(event.data);
    } catch (error) {
      // A dedicated Worker hears only its owner, which is awaiting this
      // request; answer it, or end the channel when it cannot be addressed.
      const failure = new LocalPreviewSolverFailureError('worker-communication', { cause: error });
      const requestId = readWorkshopResolverWorkerRequestId(event.data);
      try {
        if (requestId === null) host.reportError(failure);
        else replyWithFailure(requestId, failure);
      } catch (replyError) {
        host.reportError(replyError);
      }
      return;
    }
    void kernel.solveJson(request.input).then(
      (output) => {
        host.postMessage(encodeWorkshopResolverWorkerResponse({
          kind: 'result',
          requestId: request.requestId,
          output,
        }));
      },
      (error) => {
        replyWithFailure(
          request.requestId,
          asLocalPreviewSolverFailureError(error, 'solver-execution'),
        );
      },
    ).catch((replyError: unknown) => {
      // A reply that cannot be sent must still settle the owner's request.
      host.reportError(replyError);
    });
  };
  host.addEventListener('message', onMessage);
  return () => host.removeEventListener('message', onMessage);
}
