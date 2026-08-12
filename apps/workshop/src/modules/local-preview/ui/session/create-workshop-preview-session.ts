'use client';

import {
  createWorkshopPreviewRegistryResourceBytesPort,
  WorkshopPreviewSession,
  type WorkshopPreviewRegistryBytesPort,
} from '@/modules/local-preview/client/preview-session-runtime';

export type WorkshopPreviewWorkerFactory = () => Worker;

/**
 * The Worker factory must be supplied by a statically imported module: in the
 * dev server the dynamic chunk hosting this module resolves
 * `import.meta.url` to a `file://` path, which turns the Worker URL
 * cross-origin and fails construction. The caller passes a factory defined in
 * the main bundle.
 */
export function createBrowserWorkshopPreviewSession(
  registryBytes: WorkshopPreviewRegistryBytesPort,
  workerFactory: WorkshopPreviewWorkerFactory,
): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    workerFactory,
    registryBytes,
    registryResources: createWorkshopPreviewRegistryResourceBytesPort(),
  });
}
