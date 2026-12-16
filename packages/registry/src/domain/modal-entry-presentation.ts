import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';

import {
  releaseDocumentAssetEntries,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';

class WorkshopModalEntryPresentationError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop modal entry cannot be projected safely', options);
    this.name = 'WorkshopModalEntryPresentationError';
  }
}

function resolveImmutableContentUrl(
  contentBaseUrl: string,
  pathname: string,
): string {
  const canonicalBaseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const resolved = new URL(pathname, canonicalBaseUrl).toString();
  if (resolved !== `${canonicalBaseUrl}${pathname}`) {
    throw new WorkshopModalEntryPresentationError();
  }
  return resolved;
}

/**
 * Projects one verified character/worldbook entry into the shared ModalAsset.
 * ReleaseDocument measurements are joined by exact immutable URL so every
 * Workshop host opens the same stable media aspect. A replacement has no body
 * of its own, so it has no ModalAsset whatever its kind.
 */
export function projectWorkshopModalAsset(
  contentBaseUrl: string,
  packageId: string,
  version: string,
  document: ReleaseDocument,
  entryId: string,
): WorkshopModalAssetEnvelopeV4 {
  const entry = document.entries[entryId];
  // Only Worldbook and Character additions have a shared ModalAsset.
  if (!entry || isWorkshopReplacementEntry(entry) || !isWorkshopEntityEntry(entry)) {
    throw new WorkshopModalEntryPresentationError();
  }
  const dimensionsByUrl = new Map(
    releaseDocumentAssetEntries(document).map(([, asset]) => [
      resolveImmutableContentUrl(contentBaseUrl, asset.pathname),
      { width: asset.width, height: asset.height },
    ]),
  );
  const images = entry.content.images.map((image) => {
    const dimensions = dimensionsByUrl.get(image.url);
    if (!dimensions) return image;
    return { ...image, ...dimensions };
  });

  return workshopModalAssetCodecV4.encode({
    type: 'workshop',
    packageId,
    version,
    entryId,
    entryType: entry.type,
    document: { displayName: entry.content.displayName, worldbook: entry.content.worldbook, images },
  });
}
