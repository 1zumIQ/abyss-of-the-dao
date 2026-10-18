import {
  acceptWorkshopRegistrySnapshotBytesValue,
} from '@/modules/registry/client';

import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewWorkerHost,
} from './runtime';
import { browserLocalPreviewSolverKernelV1 } from './wasm-resolver-kernel';

/** Testable entry seam; production uses the build-root-only Registry acceptor. */
export function startWorkshopPreviewWorker(): () => void {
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
      resolverKernel: browserLocalPreviewSolverKernelV1,
    },
  );
}

startWorkshopPreviewWorker();
