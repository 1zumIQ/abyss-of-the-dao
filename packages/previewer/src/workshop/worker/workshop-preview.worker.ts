import { reportCaughtWorkshopBrowserFailure } from '@daoyuan/workshop-observability/failure';

import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewWorkerHost,
  type WorkshopPreviewWorkerRegistryAcceptancePort,
} from '@daoyuan/previewer/worker/runtime';
import {
  createTerminableLocalPreviewSolverKernelV1,
  type WorkshopResolverWorkerLike,
} from '@daoyuan/previewer/worker/wasm-resolver-kernel';

/** Testable entry seam; production uses the build-root-only Registry acceptor. */
export function startWorkshopPreviewWorker(
  resolverWorkerFactory: () => WorkshopResolverWorkerLike,
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort,
): () => void {
  return attachWorkshopPreviewWorker(
    globalThis as unknown as WorkshopPreviewWorkerHost,
    {
      acceptRegistrySnapshotBytes,
      resolverKernel: createTerminableLocalPreviewSolverKernelV1({
        workerFactory: resolverWorkerFactory,
      }),
      reportFailure: reportCaughtWorkshopBrowserFailure,
    },
  );
}
