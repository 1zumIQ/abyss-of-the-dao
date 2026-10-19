import {
  asLocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  decodeWorkshopResolverWorkerRequestV1,
  encodeWorkshopResolverWorkerResponseV1,
} from './resolver-worker-protocol';

type ResolverWorkerMessageListener = (event: MessageEvent<unknown>) => void;

export type WorkshopResolverWorkerHost = Readonly<{
  addEventListener(type: 'message', listener: ResolverWorkerMessageListener): void;
  removeEventListener(type: 'message', listener: ResolverWorkerMessageListener): void;
  postMessage(message: unknown): void;
}>;

export function attachWorkshopResolverWorker(
  host: WorkshopResolverWorkerHost,
  kernel: LocalPreviewSolverKernelV1,
): () => void {
  const onMessage = (event: MessageEvent<unknown>): void => {
    let request;
    try {
      request = decodeWorkshopResolverWorkerRequestV1(event.data);
    } catch {
      return;
    }
    void kernel.solve(request.input).then(
      (output) => {
        host.postMessage(encodeWorkshopResolverWorkerResponseV1({
          kind: 'result',
          requestId: request.requestId,
          output,
          memoryByteLength: kernel.memoryByteLength(),
        }));
      },
      (error) => {
        const failure = asLocalPreviewSolverFailureError(
          error,
          'solver-execution',
        );
        host.postMessage(encodeWorkshopResolverWorkerResponseV1({
          kind: 'error',
          requestId: request.requestId,
          stage: failure.stage,
          exception: failure,
        }));
      },
    );
  };
  host.addEventListener('message', onMessage);
  return () => host.removeEventListener('message', onMessage);
}
