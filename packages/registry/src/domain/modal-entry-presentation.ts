import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';

import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopAddedEntry, WorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';

import type { PublicReleaseAssetsV1 } from './contracts';

type ReleaseImage = Pick<PublicReleaseAssetsV1['assets'][number], 'url' | 'width' | 'height'>;

/** Share the verified release's image allowlist and measurements across in-page views. */
export class ReleaseImagesByUrl {
  readonly #images = new Map<string, Readonly<ReleaseImage>>();

  constructor(assets: readonly ReleaseImage[]) {
    for (const asset of assets) this.#images.set(asset.url, Object.freeze(asset));
  }

  has(url: string) {
    return this.#images.has(url);
  }

  get(url: string) {
    return this.#images.get(url);
  }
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
