import {
  managedImageOgSize,
  managedImageSchema,
  type ImageV2,
  type ManagedImage,
} from '@daoyuan/content/images';
import { workshopDymodReleaseAssetOgPathname } from '@daoyuan/content/workshop-identity/release-object-pathname';

import { registryContentBaseUrlSchema } from './authority';
import type { ReleaseDocument } from './release-document';

export type ReleaseManagedImageAsset = ReleaseDocument['assets'][string];

export type ReleaseManagedImages = Readonly<{
  /** The images whose bytes the release owns, complete for presentation, in source order. */
  images: readonly ManagedImage[];
  /**
   * The release assets behind `images`. Each one's OG derivative must be
   * prepared before `images` reaches a reader; preparing is idempotent.
   */
  assets: readonly ReleaseManagedImageAsset[];
  /** Images hosted elsewhere. They have no trusted measurement and cannot be completed. */
  external: readonly ImageV2[];
}>;

/**
 * Completes the Image v2 items of a release entry into the shared managed
 * image type. Dimensions and the placeholder come from the ReleaseDocument
 * asset the URL names; the OG resource is named by the asset and sized by the
 * shared profile, so nothing is measured or stored for it. The Image v2 fields
 * pass through unchanged, `theme` included.
 */
export function projectReleaseManagedImages(
  contentBaseUrl: string,
  document: Pick<ReleaseDocument, 'assets'>,
  images: readonly ImageV2[],
): ReleaseManagedImages {
  const baseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const assetsByUrl = new Map(
    Object.values<ReleaseManagedImageAsset>(document.assets)
      .map((asset) => [`${baseUrl}${asset.pathname}`, asset]),
  );
  const managed: ManagedImage[] = [];
  const assets = new Map<string, ReleaseManagedImageAsset>();
  const external: ImageV2[] = [];
  for (const image of images) {
    const asset = assetsByUrl.get(image.url);
    if (asset === undefined) {
      external.push(image);
      continue;
    }
    assets.set(asset.pathname, asset);
    managed.push(managedImageSchema.parse({
      ...image,
      width: asset.width,
      height: asset.height,
      blurDataURL: asset.blurDataURL,
      og: {
        url: `${baseUrl}${workshopDymodReleaseAssetOgPathname(asset.pathname)}`,
        ...managedImageOgSize(asset),
      },
    }));
  }
  return { images: managed, assets: [...assets.values()], external };
}
