import {
  workshopDymodWorldbookEntitySchemaV1,
  type WorkshopDymodWorldbookEntityV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

import type { WorldbookEntityV1 } from './entries';

export type PublishedWorldbookEntityProjectionV1 = Readonly<{
  content: WorkshopDymodWorldbookEntityV1;
  referencedAssetIds: readonly string[];
}>;

/**
 * The only source-image to published-image boundary. Authoring retains stable
 * asset IDs; every published/runtime contract carries the exact Daoyuan Image
 * shape with an immutable public URL.
 */
export function projectPublishedWorldbookEntityV1(
  source: WorldbookEntityV1,
  resolveAssetUrl: (assetId: string) => string,
): PublishedWorldbookEntityProjectionV1 {
  const referencedAssetIds: string[] = [];
  const content = workshopDymodWorldbookEntitySchemaV1.parse({
    displayName: source.displayName,
    worldbook: source.worldbook,
    images: source.images.map(({ assetId, ...metadata }) => {
      referencedAssetIds.push(assetId);
      return {
        url: resolveAssetUrl(assetId),
        ...metadata,
      };
    }),
  });

  return Object.freeze({
    content,
    referencedAssetIds: Object.freeze(referencedAssetIds),
  });
}
