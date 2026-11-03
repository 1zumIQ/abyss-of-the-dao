import {
  workshopDymodWorldbookEntitySchemaV1,
  type WorkshopDymodWorldbookEntityV1,
} from '@daoyuan/domain/dymod/contracts';

import { workshopEntryContentSchemaAt } from '@daoyuan/domain/entry-content';
import type { z } from 'zod';

// The authoring entity body, whose images still name package assets.
const sourceWorldbookEntitySchemaV1 = workshopEntryContentSchemaAt(1, 'released', 'worldbook');
type WorldbookEntityV1 = z.infer<typeof sourceWorldbookEntitySchemaV1>;

type PublishedWorldbookEntityProjectionV1 = Readonly<{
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
