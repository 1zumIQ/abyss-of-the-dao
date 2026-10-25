import {
  asLocalPreviewSolverFailureError,
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  decodeWorkshopResolverWorkerRequestV2,
  encodeWorkshopResolverWorkerResponseV2,
  readWorkshopResolverWorkerRequestId,
} from './resolver-worker-protocol';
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
  kernel: LocalPreviewSolverKernelV1,
): () => void {
  const replyWithFailure = (requestId: number, failure: LocalPreviewSolverFailureError): void => {
    host.postMessage(encodeWorkshopResolverWorkerResponseV2({
      kind: 'error',
      requestId,
      stage: failure.stage,
      exception: projectWorkshopWorkerException(failure),
    }));
  };
  const onMessage = (event: MessageEvent<unknown>): void => {
    let request;
    try {
      request = decodeWorkshopResolverWorkerRequestV2(event.data);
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
    void kernel.solve(request.input).then(
      (output) => {
        host.postMessage(encodeWorkshopResolverWorkerResponseV2({
          kind: 'result',
          requestId: request.requestId,
          output,
          memoryByteLength: kernel.memoryByteLength(),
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
