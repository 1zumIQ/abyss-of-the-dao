import { isDeepStrictEqual } from 'node:util';

import * as Effect from 'effect/Effect';

import type { ImagesProvision } from '@daoyuan/app-manifest/provisions';
import { blocked, failed } from '@daoyuan/cli/operation';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import {
  cleanUnusedImageAssets,
  createImageCleanupR2Client,
  DEFAULT_IMAGE_CLEANUP_DIRECTORY,
  IMAGE_ASSET_CLEANUP_MANIFEST_PATH,
  normalizeImageCleanupDirectory,
} from '@daoyuan/data/image-cleanup';
import { readImageAssetManifest, writeImageAssetManifest, type ImageAssetManifest } from '@daoyuan/data/image-manifest';
import {
  IMAGE_ASSET_MANIFEST_PATH,
  readSourceImageEntries,
  resolveImageSyncVersions,
  syncImageAssetsWithSummary,
  type SourceImageEntry,
} from '@daoyuan/data/image-sync';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
  readCatalog: (versions) => ({
    entries: readSourceImageEntries(versions as readonly ConcreteVersionKey[]),
    current: readImageAssetManifest(IMAGE_ASSET_MANIFEST_PATH),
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
  cleanupClient: (context) => runPromise(portStep(() => createImageCleanupR2Client({ environment: context.environment })).pipe(
    // Wrangler output can carry the token, so the cause is not kept.
    Effect.mapError(() => blocked(
      'Cloudflare R2 credentials are unavailable: set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or log in with wrangler for a single account',
      { missing: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] },
    )),
  )),
  clean: ({ manifest, directory, apply, client }) => cleanUnusedImageAssets({
    manifest: manifest as ImageAssetManifest,
    directory,
    apply,
    listObjects: (client as CleanupClient).listObjects,
    deleteObject: (client as CleanupClient).deleteObject,
  }),
} satisfies ImagesProvision;
