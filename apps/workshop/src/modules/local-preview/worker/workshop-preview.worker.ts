import {
  acceptWorkshopRegistrySnapshotBytesValue,
} from '@/modules/registry/client';
import { reportCaughtWorkshopBrowserFailure } from '@daoyuan/workshop-observability/failure';

import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewWorkerHost,
} from '@daoyuan/previewer/worker/runtime';
import {
  createTerminableLocalPreviewSolverKernelV1,
  type WorkshopResolverWorkerLike,
} from '@daoyuan/previewer/worker/wasm-resolver-kernel';

/** Testable entry seam; production uses the build-root-only Registry acceptor. */
export function startWorkshopPreviewWorker(
  resolverWorkerFactory: () => WorkshopResolverWorkerLike,
): () => void {
  return attachWorkshopPreviewWorker(
    globalThis as unknown as WorkshopPreviewWorkerHost,
    {
      acceptRegistrySnapshotBytes: async (input) => {
        const accepted = await acceptWorkshopRegistrySnapshotBytesValue(input);
        return Object.freeze({
          descriptor: accepted.descriptor,
          index: accepted.index,
        });
      },
      resolverKernel: createTerminableLocalPreviewSolverKernelV1({
        workerFactory: resolverWorkerFactory,
      }),
      reportFailure: reportCaughtWorkshopBrowserFailure,
    },
  );
}
