import 'server-only';

import { projectMaterializedArtifactAdmission } from './materialized/artifact';
import { assertRegistrySnapshotDescriptorFreshAtV1 } from '@daoyuan/domain/registry/snapshot';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import {
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';

import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import {
  projectWorkshopModalAsset,
} from '@daoyuan/registry/domain/modal-entry-presentation';
import type {
  loadVerifiedMaterializedReleaseDocument,
} from './materialized/release-document';
import type { WorkshopMaterializedRegistryRuntime } from './materialized/read-runtime';
import type { MaterializedRegistrySnapshot } from './materialized/registry-reader';

type WorkshopModalEntryProjection = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  packageId: string;
  version: string;
  entryId: string;
}>;

export type WorkshopModalEntryDependencies = Readonly<{
  loadSnapshot: () => Promise<MaterializedRegistrySnapshot>;
  getRuntime: () => Pick<WorkshopMaterializedRegistryRuntime, 'fetchReleaseDocumentBytes'>;
  loadVerified: typeof loadVerifiedMaterializedReleaseDocument;
  now?: () => number;
}>;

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
    // Only Worldbook and Character entities have a modal asset.
    if (!entry || !isWorkshopEntityEntry(entry)) return null;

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
