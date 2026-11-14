import { isDeepStrictEqual } from 'node:util';

import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { blocked, failed } from '@daoyuan/cli/operation';
import type { ImagesProvision } from '@daoyuan/app-manifest/provisions';

import {
  cleanUnusedImageAssets,
  createImageCleanupR2Client,
  DEFAULT_IMAGE_CLEANUP_DIRECTORY,
  IMAGE_ASSET_CLEANUP_MANIFEST_PATH,
  normalizeImageCleanupDirectory,
} from './clean-r2-images';
import { readImageAssetManifest, writeImageAssetManifest, type ImageAssetManifest } from './image-manifest';
import {
  IMAGE_ASSET_MANIFEST_PATH,
  readImageAssetManifestForSync,
  readSourceImageEntries,
  resolveImageSyncVersions,
  syncImageAssetsWithSummary,
  type SourceImageEntry,
} from './sync-r2-images';

type CleanupClient = Awaited<ReturnType<typeof createImageCleanupR2Client>>;

/** Source URLs whose manifest entry a sync would add, remove or rewrite. */
export function diffImageAssetManifestEntries(current: ImageAssetManifest, next: ImageAssetManifest) {
  const sourceUrls = [...new Set([...Object.keys(current.entries), ...Object.keys(next.entries)])]
    .sort((left, right) => left.localeCompare(right));
  const diff = { added: [] as string[], removed: [] as string[], changed: [] as string[] };
  for (const sourceUrl of sourceUrls) {
    const before = current.entries[sourceUrl];
    const after = next.entries[sourceUrl];
    if (!before) diff.added.push(sourceUrl);
    else if (!after) diff.removed.push(sourceUrl);
    else if (!isDeepStrictEqual(before, after)) diff.changed.push(sourceUrl);
  }
  return diff;
}

export function selectImageSyncVersions(
  selection: Readonly<{ versions?: readonly string[]; all: boolean }>,
): ConcreteVersionKey[] {
  if (selection.all) return [...REGISTERED_VERSION_KEYS];
  try {
    return resolveImageSyncVersions(selection.versions ?? []);
  } catch (error) {
    throw failed(`${(error as Error).message}; registered versions: ${REGISTERED_VERSION_KEYS.join(', ')}`);
  }
}

/** The catalog's R2 image assets, for the `assets images` commands. */
export const catalogImages = {
  manifestPath: IMAGE_ASSET_MANIFEST_PATH,
  selectVersions: selectImageSyncVersions,
  readCatalog: (versions, all) => ({
    entries: readSourceImageEntries(versions as readonly ConcreteVersionKey[]),
    current: readImageAssetManifestForSync(IMAGE_ASSET_MANIFEST_PATH, all),
  }),
  sync: ({ entries, current, ...options }, context) => syncImageAssetsWithSummary({
    ...options,
    entries: entries as SourceImageEntry[],
    manifest: current as ImageAssetManifest,
    environment: context.environment,
    log: context.log,
  }),
  diff: (current, next) => diffImageAssetManifestEntries(current as ImageAssetManifest, next as ImageAssetManifest),
  writeManifest: (manifest) => writeImageAssetManifest(manifest as ImageAssetManifest, IMAGE_ASSET_MANIFEST_PATH),
  cleanupDirectory: (directory) => normalizeImageCleanupDirectory(directory ?? DEFAULT_IMAGE_CLEANUP_DIRECTORY),
  readCleanupManifest: () => readImageAssetManifest(IMAGE_ASSET_CLEANUP_MANIFEST_PATH),
  async cleanupClient(context) {
    try {
      return await createImageCleanupR2Client({ environment: context.environment });
    } catch {
      // Wrangler output can carry the token, so the cause is not kept.
      throw blocked(
        'Cloudflare R2 credentials are unavailable: set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or log in with wrangler for a single account',
        { missing: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] },
      );
    }
  },
  clean: ({ manifest, directory, apply, client }) => cleanUnusedImageAssets({
    manifest: manifest as ImageAssetManifest,
    directory,
    apply,
    listObjects: (client as CleanupClient).listObjects,
    deleteObject: (client as CleanupClient).deleteObject,
  }),
} satisfies ImagesProvision;
