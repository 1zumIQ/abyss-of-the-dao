import 'server-only';

import type { ManagedImageAsset } from '@daoyuan/content/images';
import { CATALOG_IMAGE_NAMESPACE } from '@daoyuan/content/images/limits';

/** Projects a generated character image URL onto the configured asset origin. */
export function projectAssetUrl(url: string, assetOrigin: string | null): string {
  if (!assetOrigin) return url;
  const parsed = new URL(url);
  if (!parsed.pathname.startsWith(`/${CATALOG_IMAGE_NAMESPACE}/`)) return url;
  return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, assetOrigin).toString();
}

/** Projects both display and Open Graph resources through the deployment's asset origin. */
export function projectManagedImagesToAssetOrigin<ImageSource extends ManagedImageAsset>(
  images: readonly ImageSource[],
  origin: string | null,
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
