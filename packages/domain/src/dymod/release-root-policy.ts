import { compareBinaryText } from '@daoyuan/schema/text';

export const WORKSHOP_DYMOD_COVER_ASSET_PATH = 'assets/cover.webp' as const;

/** The image that represents a release wherever it is listed: its cover, else its asset with the lowest ID. */
export function releaseThumbnailAsset<Asset extends Readonly<{ path: string }>>(
  assets: Readonly<Record<string, Asset>>,
): readonly [assetId: string, asset: Asset] | undefined {
  const candidates = Object.entries(assets);
  return candidates.find(([, asset]) => asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH)
    ?? candidates.sort(([left], [right]) => compareBinaryText(left, right))[0];
}

/**
 * Returns assets that belong to the package release independently of content
 * references. Every producer and consumer still verifies its own resource
 * closure; this function owns only the shared package-level root policy.
 */
export function workshopDymodPackageReleaseRootAssetIds(
  assets: Readonly<Record<string, Readonly<{ path: string }>>>,
): readonly string[] {
  return Object.entries(assets)
    .filter(([, asset]) => asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH)
    .map(([assetId]) => assetId);
}
