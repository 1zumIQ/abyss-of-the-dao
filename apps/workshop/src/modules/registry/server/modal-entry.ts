import 'server-only';

import { cache } from 'react';

import {
  type WorkshopDymodWorldbookEntityV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import {
  workshopDymodEntryIdSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';
import {
  decodeCanonicalWorkshopRouteSegment,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetDataV4,
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/catalog/modal/asset';

import { WorkshopRegistryError } from '@/modules/registry/domain/errors';
import type { ReleaseDocument } from '@/modules/registry/domain/release-document';
import {
  loadVerifiedMaterializedReleaseDocument,
} from './materialized-release-document';
import {
  getWorkshopMaterializedRegistryRuntime,
  loadWorkshopMaterializedRegistrySnapshot,
} from './materialized-read-runtime';

export type WorkshopModalEntryRouteParams = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
}>;

export type WorkshopModalEntryProjection = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  packageId: string;
  version: string;
  entryId: string;
}>;

export type WorkshopModalEntryDependencies = Readonly<{
  loadSnapshot: typeof loadWorkshopMaterializedRegistrySnapshot;
  getRuntime: typeof getWorkshopMaterializedRegistryRuntime;
  loadVerified: typeof loadVerifiedMaterializedReleaseDocument;
}>;

const defaultDependencies: WorkshopModalEntryDependencies = {
  loadSnapshot: loadWorkshopMaterializedRegistrySnapshot,
  getRuntime: getWorkshopMaterializedRegistryRuntime,
  loadVerified: loadVerifiedMaterializedReleaseDocument,
};

function decodeRouteParams(
  params: WorkshopModalEntryRouteParams,
): Readonly<{ packageId: string; version: string; entryId: string }> | null {
  const decodedPackageId = decodeCanonicalWorkshopRouteSegment(params.packageId);
  const decodedVersion = decodeCanonicalWorkshopRouteSegment(params.version);
  const decodedEntryId = decodeCanonicalWorkshopRouteSegment(params.entryId);
  if (decodedPackageId === null || decodedVersion === null || decodedEntryId === null) return null;

  const packageId = workshopDymodPackageIdSchemaV1.safeParse(decodedPackageId);
  const version = workshopDymodVersionSchemaV1.safeParse(decodedVersion);
  const entryId = workshopDymodEntryIdSchemaV1.safeParse(decodedEntryId);
  if (!packageId.success || !version.success || !entryId.success) return null;
  return { packageId: packageId.data, version: version.data, entryId: entryId.data };
}

/**
 * Backfills verified ReleaseDocument asset dimensions onto modal images by
 * exact immutable-content URL. Images outside the release asset set keep no
 * dimensions; the modal layout falls back to a default aspect for them.
 */
function withVerifiedImageDimensions(
  content: WorkshopDymodWorldbookEntityV1,
  assets: ReleaseDocument['assets'],
  contentBaseUrl: string,
): WorkshopModalAssetDataV4['document'] {
  const assetList = Object.values(assets);
  if (assetList.length === 0 || content.images.length === 0) return content;
  const dimensionsByUrl = new Map(
    assetList.map((asset) => [
      `${contentBaseUrl}${asset.pathname}`,
      { width: asset.width, height: asset.height },
    ]),
  );
  let matched = false;
  const images = content.images.map((image) => {
    const dimensions = dimensionsByUrl.get(image.url);
    if (!dimensions) return image;
    matched = true;
    return { ...image, ...dimensions };
  });
  return matched ? { ...content, images } : content;
}

export async function loadWorkshopModalEntryWithDependencies(
  params: WorkshopModalEntryRouteParams,
  dependencies: WorkshopModalEntryDependencies,
): Promise<WorkshopModalEntryProjection | null> {
  const identities = decodeRouteParams(params);
  if (!identities) return null;

  try {
    const snapshot = await dependencies.loadSnapshot();
    const runtime = dependencies.getRuntime();
    const verified = await dependencies.loadVerified(
      snapshot,
      identities.packageId,
      identities.version,
      runtime.fetchReleaseDocumentBytes,
    );
    const entry = verified.document.entries[identities.entryId];
    if (!entry || entry.type === 'regex') return null;

    return Object.freeze({
      ...identities,
      asset: workshopModalAssetCodecV4.encode({
        type: 'workshop',
        packageId: identities.packageId,
        version: identities.version,
        entryId: identities.entryId,
        entryType: entry.type,
        document: withVerifiedImageDimensions(
          entry.content,
          verified.document.assets,
          snapshot.descriptor.contentBaseUrl,
        ),
      }),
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

export const loadWorkshopModalEntry = cache(
  async (params: WorkshopModalEntryRouteParams) => (
    loadWorkshopModalEntryWithDependencies(params, defaultDependencies)
  ),
);
