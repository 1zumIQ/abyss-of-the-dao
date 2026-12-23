import { createWorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';

import { recordWorkshopPreviewWorkerFailure } from '@daoyuan/previewer/worker/failure-reporter';
import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewCoreOriginalsReader,
  type WorkshopPreviewWorkerHost,
  type WorkshopPreviewWorkerRegistryAcceptancePort,
} from '@daoyuan/previewer/worker/runtime';
import {
  createTerminableLocalPreviewSolverKernelV1,
  type WorkshopResolverWorkerLike,
} from '@daoyuan/previewer/worker/wasm-resolver-kernel';

/**
 * The card originals documents of the Workshop this Worker was loaded from:
 * the Worker shares the Workshop page's origin, which serves the documents.
 */
function workshopCoreOriginalsReader(): WorkshopPreviewCoreOriginalsReader {
  const reader = createWorkshopCardOriginalsReader({
    workshopOrigin: globalThis.location.origin,
    fetch: (url, init) => globalThis.fetch(url, init),
    digestSha256Hex,
  });
  return async (card) => {
    const load = await reader.load(card);
    // The preview shows an entry without an original as unavailable.
    return load.status === 'loaded' ? load.originals : new Map();
  };
}

/** Testable entry seam; production uses the build-root-only Registry acceptor. */
export function startWorkshopPreviewWorker(
  resolverWorkerFactory: () => WorkshopResolverWorkerLike,
  acceptRegistrySnapshotBytes: WorkshopPreviewWorkerRegistryAcceptancePort,
  readCoreOriginals: WorkshopPreviewCoreOriginalsReader = workshopCoreOriginalsReader(),
): () => void {
  return attachWorkshopPreviewWorker(
    globalThis as unknown as WorkshopPreviewWorkerHost,
    {
      acceptRegistrySnapshotBytes,
      resolverKernel: createTerminableLocalPreviewSolverKernelV1({
        workerFactory: resolverWorkerFactory,
      }),
      reportFailure: recordWorkshopPreviewWorkerFailure,
      readCoreOriginals,
    },
  );
}
