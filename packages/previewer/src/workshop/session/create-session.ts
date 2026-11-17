'use client';

import {
  createWorkshopPreviewRegistryResourceBytesPort,
} from '@daoyuan/previewer/workshop/client/release-document-fetch';
import {
  WorkshopPreviewSession,
  type WorkshopPreviewRegistryBytesPort,
} from '@daoyuan/previewer/workshop/client/session';

import type { WorkshopPreviewRegistryResourceReader } from '@daoyuan/previewer/workshop/client/release-document-fetch';

export type WorkshopPreviewWorkerFactory = () => Worker;

/**
 * Worker asset ownership stays in the statically imported platform provider.
 * That keeps each bundler responsible for emitting the asset and producing a
 * browser-safe public URL instead of resolving it from this dynamic session
 * chunk.
 */
export function createBrowserWorkshopPreviewSession(
  registryBytes: WorkshopPreviewRegistryBytesPort,
  workerFactory: WorkshopPreviewWorkerFactory,
  registryResourceReader: WorkshopPreviewRegistryResourceReader,
): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    workerFactory,
    registryBytes,
    registryResources: createWorkshopPreviewRegistryResourceBytesPort(registryResourceReader),
  });
}
