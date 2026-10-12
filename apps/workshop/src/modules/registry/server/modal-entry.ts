import 'server-only';

import { projectMaterializedArtifactAdmission } from './materialized-artifact';
import { assertRegistrySnapshotDescriptorFreshAtV1 } from '@/modules/registry/domain/snapshot-descriptor';

import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@/modules/registry/domain/preview-route';
import {
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/catalog/modal/asset';

import { WorkshopRegistryError } from '@/modules/registry/domain/errors';
import {
  projectWorkshopModalAsset,
} from '@/modules/registry/domain/modal-entry-presentation';
import {
  loadVerifiedMaterializedReleaseDocument,
} from './materialized-release-document';
import {
  getWorkshopMaterializedRegistryRuntime,
  loadWorkshopMaterializedRegistrySnapshot,
} from './materialized-read-runtime';

export type WorkshopModalEntryProjection = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  packageId: string;
  version: string;
  entryId: string;
}>;

export type WorkshopModalEntryDependencies = Readonly<{
  loadSnapshot: typeof loadWorkshopMaterializedRegistrySnapshot;
  getRuntime: () => Pick<ReturnType<typeof getWorkshopMaterializedRegistryRuntime>, 'fetchReleaseDocumentBytes'>;
  loadVerified: typeof loadVerifiedMaterializedReleaseDocument;
  now?: () => number;
}>;

const defaultDependencies: WorkshopModalEntryDependencies = {
  loadSnapshot: loadWorkshopMaterializedRegistrySnapshot,
  getRuntime: getWorkshopMaterializedRegistryRuntime,
  loadVerified: loadVerifiedMaterializedReleaseDocument,
};


export async function loadWorkshopModalEntryWithDependencies(
  params: WorkshopModalEntryRouteParams,
  dependencies: WorkshopModalEntryDependencies,
): Promise<WorkshopModalEntryProjection | null> {
  const identities = decodeWorkshopPreviewRouteParams(params);
  if (!identities) return null;

  try {
    const snapshot = await dependencies.loadSnapshot();
    const now = dependencies.now ?? Date.now;
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    projectMaterializedArtifactAdmission(snapshot, identities);
    const runtime = dependencies.getRuntime();
    const verified = await dependencies.loadVerified(
      snapshot,
      identities.packageId,
      identities.version,
      runtime.fetchReleaseDocumentBytes,
    );
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    const entry = verified.document.entries[identities.entryId];
    if (!entry || entry.type === 'regex') return null;

    return Object.freeze({
      ...identities,
      asset: projectWorkshopModalAsset(
        snapshot.descriptor.contentBaseUrl,
        identities.packageId,
        identities.version,
        verified.document,
        identities.entryId,
      ),
    });
  } catch (error) {
    if (
      error instanceof WorkshopRegistryError
      && (error.code === 'PACKAGE_NOT_FOUND' || error.code === 'RELEASE_NOT_FOUND')
    ) {
      return null;
    }
    throw error;
  }
}

export const loadWorkshopModalEntry = (params: WorkshopModalEntryRouteParams) => (
  loadWorkshopModalEntryWithDependencies(params, defaultDependencies)
);
