import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import {
  getImageRequest,
  progressiveImageThumbnailDimensions,
} from '@/platform/image/client';

export function resolvePortraitPreviewImage(portrait: PortraitAsset) {
  const sourceUrl = portrait.url.trim();
  const dimensions = progressiveImageThumbnailDimensions(portrait);
  if (!sourceUrl || !dimensions) return undefined;

  return {
    sourceUrl,
    resourceUrl: getImageRequest({ src: sourceUrl, ...dimensions }).src,
    ...dimensions,
  };
}
