import { directBrowserLocalPreviewSolverKernelV1 } from './direct-wasm-resolver-kernel';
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
): () => void {
  const onMessage = (event: MessageEvent<unknown>): void => {
    let request;
    try {
      request = decodeWorkshopResolverWorkerRequestV1(event.data);
    } catch {
      return;
    }
    void directBrowserLocalPreviewSolverKernelV1.solve(request.input).then(
      (output) => {
        host.postMessage(encodeWorkshopResolverWorkerResponseV1({
          kind: 'result',
          requestId: request.requestId,
          output,
          memoryByteLength:
            directBrowserLocalPreviewSolverKernelV1.memoryByteLength(),
        }));
      },
      () => {
        host.postMessage(encodeWorkshopResolverWorkerResponseV1({
          kind: 'error',
          requestId: request.requestId,
        }));
      },
    );
  };
  host.addEventListener('message', onMessage);
  return () => host.removeEventListener('message', onMessage);
}

attachWorkshopResolverWorker(
  globalThis as unknown as WorkshopResolverWorkerHost,
);
