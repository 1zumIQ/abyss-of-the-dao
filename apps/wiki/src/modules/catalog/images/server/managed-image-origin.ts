import 'server-only';

import type { ManagedImageAsset } from '@daoyuan/catalog/images';

import { projectAssetUrl } from '@/platform/assets/config';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';

/** Projects both display and Open Graph resources through Wiki's selected asset origin. */
export function projectManagedImagesToAssetOrigin<ImageSource extends ManagedImageAsset>(
  images: readonly ImageSource[],
  origin: string | null = parseWikiProviderAssetOriginConfig(process.env).origin,
): ImageSource[] {
  if (!origin) return [...images];

  return images.map((image) => ({
    ...image,
    url: projectAssetUrl(image.url, origin),
    og: {
      ...image.og,
      url: projectAssetUrl(image.og.url, origin),
    },
  }));
}
