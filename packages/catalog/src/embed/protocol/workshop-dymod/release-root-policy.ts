export const WORKSHOP_DYMOD_COVER_ASSET_PATH = 'assets/cover.webp' as const;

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
