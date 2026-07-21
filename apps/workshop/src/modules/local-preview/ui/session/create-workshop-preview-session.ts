'use client';

import {
  createWorkshopRegistrySnapshotClient,
  type WorkshopRegistrySnapshotAcceptance,
  type WorkshopRegistrySnapshotClient,
  type WorkshopRegistrySnapshotHandle,
} from '@/modules/registry/client';

import {
  createWorkshopPreviewRegistryResourceBytesPort,
  WorkshopPreviewSession,
  type WorkshopPreviewRegistryBytesPort,
} from '@/modules/local-preview/client';

const WORKSHOP_REGISTRY_CURRENT_PATHNAME =
  '/workshop-static/registry/v1/current.json';

export function resolveWorkshopRegistryCurrentUrl(
  publicSiteOrigin: string,
): string {
  let origin: URL;
  try {
    origin = new URL(publicSiteOrigin);
  } catch {
    throw new TypeError('Workshop Registry current URL is invalid');
  }
  if (
    (origin.protocol !== 'https:' && origin.protocol !== 'http:')
    || origin.origin !== publicSiteOrigin
    || origin.username !== ''
    || origin.password !== ''
  ) {
    throw new TypeError('Workshop Registry current URL is invalid');
  }
  return new URL(WORKSHOP_REGISTRY_CURRENT_PATHNAME, origin).toString();
}

type WorkshopPreviewRegistrySnapshotClientPort = Readonly<{
  load(): Promise<Readonly<{
    source: WorkshopRegistrySnapshotAcceptance['source'];
    handle: Pick<
      WorkshopRegistrySnapshotHandle,
      'copyDescriptorBytes' | 'copyIndexBytes'
    >;
  }>>;
}>;

type WorkshopPreviewRegistrySnapshotClientFactory =
  () => WorkshopPreviewRegistrySnapshotClientPort;

function createDefaultSnapshotClient(): WorkshopRegistrySnapshotClient {
  return createWorkshopRegistrySnapshotClient({
    // The mutable pointer is deliberately served by the same-origin private
    // Route Handler. Only immutable Index/ReleaseDocument locators use the
    // descriptor's authenticated public contentBaseUrl.
    currentUrl: resolveWorkshopRegistryCurrentUrl(globalThis.location.origin),
  });
}

/** Narrow injection seam keeps verified source metadata attached to copied bytes. */
export function createWorkshopPreviewRegistryBytesPort(
  createSnapshotClient: WorkshopPreviewRegistrySnapshotClientFactory =
    createDefaultSnapshotClient,
): WorkshopPreviewRegistryBytesPort {
  let snapshotClient: WorkshopPreviewRegistrySnapshotClientPort | null = null;

  return Object.freeze({
    async loadForWorker() {
      snapshotClient ??= createSnapshotClient();
      const { handle, source } = await snapshotClient.load();
      return Object.freeze({
        source,
        descriptorBytes: handle.copyDescriptorBytes(),
        indexBytes: handle.copyIndexBytes(),
      });
    },
  });
}

export function createBrowserWorkshopPreviewSession(): WorkshopPreviewSession {
  return new WorkshopPreviewSession({
    workerFactory: () => new Worker(
      new URL('../../worker/workshop-preview.worker.ts', import.meta.url),
      { name: 'daoyuan-workshop-preview', type: 'module' },
    ),
    registryBytes: createWorkshopPreviewRegistryBytesPort(),
    registryResources: createWorkshopPreviewRegistryResourceBytesPort(),
  });
}
