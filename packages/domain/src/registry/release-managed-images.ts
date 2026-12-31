import {
  managedImageOgSize,
  managedImageSchema,
  type ImageV2,
  type ManagedImage,
} from '@daoyuan/content/images';
import { workshopDymodReleaseAssetOgPathname } from '@daoyuan/content/workshop-identity/release-object-pathname';

import { compareBinaryText } from '@daoyuan/schema/text';
import { registryContentBaseUrlSchema, registryContentUrl } from './authority';
import { releaseDocumentAssetEntries, type ReleaseDocument } from './release-document';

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

type AssetIndex = {
  ordered?: ReturnType<typeof releaseDocumentAssetEntries>;
  byPath?: Map<string, ReleaseManagedImageAsset>;
};
const indexes = new WeakMap<ReleaseDocument['assets'], AssetIndex>();

/**
 * Both the Wiki and Workshop measure only exact release URLs. Store just
 * asset references with an immutable release. A gallery can slice in ID
 * order before resolving URLs, and an entry can look up one image directly.
 */
export function releaseImageIndex(contentBaseUrl: string, document: Pick<ReleaseDocument, 'assets'>) {
  const baseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  let index = indexes.get(document.assets);
  if (!index) {
    index = {};
    if (Object.isFrozen(document.assets)) indexes.set(document.assets, index);
  }

  function url(asset: ReleaseManagedImageAsset) {
    const resolved = registryContentUrl(baseUrl, asset.pathname);
    if (resolved === null) throw new TypeError('Release asset escaped its authenticated content origin');
    return resolved;
  }

  const lookup = (destination: string) => {
    if (!destination.startsWith(baseUrl)) return undefined;
    const images = index.byPath ??= new Map(Object.values<ReleaseManagedImageAsset>(document.assets)
      .map(asset => [asset.pathname, asset]));
    const asset = images.get(destination.slice(baseUrl.length));
    return asset && url(asset) === destination ? asset : undefined;
  };

  return {
    baseUrl,
    url,
    lookup,
    ordered: () => index.ordered ??= releaseDocumentAssetEntries(document)
      .sort(([left], [right]) => compareBinaryText(left, right)),
  };
}

/**
 * Indexes a release once for all its entries. The asset named by the URL
 * supplies dimensions and the placeholder. Its pathname and the shared
 * profile determine the OG resource. Image v2 fields pass through unchanged,
 * `theme` included.
 */
export function createReleaseImageProjector(
  contentBaseUrl: string,
  document: Pick<ReleaseDocument, 'assets'>,
) {
  const { baseUrl, lookup } = releaseImageIndex(contentBaseUrl, document);
  return (images: readonly ImageV2[]): ReleaseManagedImages => {
    const managed: ManagedImage[] = [];
    const assets = new Map<string, ReleaseManagedImageAsset>();
    const external: ImageV2[] = [];
    for (const image of images) {
      const asset = lookup(image.url);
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
  };
}
