import { acceptWorkshopRegistrySnapshotBytes } from '@/modules/registry/client';

import {
  attachWorkshopPreviewWorker,
  type WorkshopPreviewWorkerHost,
} from './runtime';

/** Testable entry seam; production uses the build-root-only Registry acceptor. */
export function startWorkshopPreviewWorker(): () => void {
  return attachWorkshopPreviewWorker(
    globalThis as unknown as WorkshopPreviewWorkerHost,
    { acceptRegistrySnapshotBytes: acceptWorkshopRegistrySnapshotBytes },
  );
}

startWorkshopPreviewWorker();
