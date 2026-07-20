'use client';

import {
  createWorkshopRegistrySnapshotClient,
  getWorkshopRegistryBuildTrustRoot,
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
  'workshop-static/registry/v1/current.json';

export function resolveWorkshopRegistryCurrentUrl(
  contentBaseUrl: string,
): string {
  const currentUrl = new URL(
    WORKSHOP_REGISTRY_CURRENT_PATHNAME,
    contentBaseUrl,
  );
  const expected = `${contentBaseUrl}${WORKSHOP_REGISTRY_CURRENT_PATHNAME}`;
  if (
    currentUrl.protocol !== 'https:'
    || currentUrl.username !== ''
    || currentUrl.password !== ''
    || currentUrl.pathname !== `/${WORKSHOP_REGISTRY_CURRENT_PATHNAME}`
    || currentUrl.search !== ''
    || currentUrl.hash !== ''
    || currentUrl.toString() !== expected
  ) {
    throw new TypeError('Workshop Registry current URL is invalid');
  }
  return expected;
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
  const trustRoot = getWorkshopRegistryBuildTrustRoot();
  return createWorkshopRegistrySnapshotClient({
    currentUrl: resolveWorkshopRegistryCurrentUrl(
      trustRoot.contentBaseUrl,
    ),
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
