import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';

import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopAddedEntry, WorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

type ReleaseImage = Readonly<{ url: string; width: number; height: number }>;

export type ReleaseImagesByUrl = ReadonlyMap<string, ReleaseImage>;

export function indexReleaseImages(assets: readonly ReleaseImage[]): ReleaseImagesByUrl {
  return new Map(assets.map(asset => [asset.url, asset]));
}

/**
 * Projects one verified character/worldbook entry into the shared ModalAsset.
 * ReleaseDocument measurements are joined by exact immutable URL so every
 * Workshop host opens the same stable media aspect. A replacement has no body
 * of its own, so it has no ModalAsset whatever its kind.
 */
export function projectWorkshopModalAsset(
  dimensionsByUrl: ReleaseImagesByUrl,
  packageId: string,
  version: string,
  entry: WorkshopEntityEntry<WorkshopAddedEntry<ReleaseDocumentEntry>>,
  entryId: string,
): WorkshopModalAssetEnvelopeV4 {
  const images = entry.content.images.map((image) => {
    const dimensions = dimensionsByUrl.get(image.url);
    if (!dimensions) return image;
    return { ...image, width: dimensions.width, height: dimensions.height };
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
