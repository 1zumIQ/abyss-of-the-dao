'use client';

import {
  createWorkshopPreviewRegistryResourceBytesPort,
  WorkshopPreviewSession,
  type WorkshopPreviewRegistryBytesPort,
} from '@/modules/local-preview/client/preview-session-runtime';

export function createBrowserWorkshopPreviewSession(
  registryBytes: WorkshopPreviewRegistryBytesPort,
): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    workerFactory: () => new Worker(
      new URL('../../worker/workshop-preview.worker.ts', import.meta.url),
      { name: 'daoyuan-workshop-preview', type: 'module' },
    ),
    registryBytes,
    registryResources: createWorkshopPreviewRegistryResourceBytesPort(),
  });
}
