import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';

import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { blocked, failed, type OperationContext } from '@daoyuan/cli/operation';

import type { ImageAssetManifest } from '../../images/image-manifest';
import {
  IMAGE_ASSET_MANIFEST_PATH,
  readImageAssetManifestForSync,
  readSourceImageEntries,
  resolveImageSyncVersions,
  syncImageAssetsWithSummary,
  type ImageAssetSyncSummary,
} from '../../images/sync-r2-images';

export type ImageManifestDiff = Readonly<{
  added: string[];
  removed: string[];
  changed: string[];
}>;

/** Source URLs whose manifest entry a sync would add, remove or rewrite. */
export function diffImageAssetManifestEntries(
  current: ImageAssetManifest,
  next: ImageAssetManifest,
): ImageManifestDiff {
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
  input: Readonly<{ versions?: readonly string[]; all: boolean }>,
): ConcreteVersionKey[] {
  if (input.all) return [...REGISTERED_VERSION_KEYS];
  try {
    return resolveImageSyncVersions(input.versions ?? []);
  } catch (error) {
    throw failed(`${(error as Error).message}; registered versions: ${REGISTERED_VERSION_KEYS.join(', ')}`);
  }
}

function requireAssetOrigin(context: OperationContext): string {
  const origin = context.environment.DAOYUAN_ASSET_ORIGIN?.trim();
  if (!origin) {
    throw blocked('DAOYUAN_ASSET_ORIGIN is required for image synchronization', { missing: ['DAOYUAN_ASSET_ORIGIN'] });
  }
  return origin;
}

export type ImageSyncRun = Readonly<{
  versions: ConcreteVersionKey[];
  current: ImageAssetManifest;
  next: ImageAssetManifest | null;
  summary: ImageAssetSyncSummary;
  diff: ImageManifestDiff | null;
}>;

/** Reads the selected sources and the checked-in manifest, then runs the sync engine. */
export async function runImageSync(
  input: Readonly<{ versions?: readonly string[]; all: boolean; force: boolean; dryRun: boolean; verifyContent: boolean }>,
  context: OperationContext,
): Promise<ImageSyncRun> {
  const versions = selectImageSyncVersions(input);
  const cdnBaseUrl = requireAssetOrigin(context);
  const { entries, current } = await context.steps.run('read-catalog', async () => ({
    entries: readSourceImageEntries(versions),
    current: readImageAssetManifestForSync(IMAGE_ASSET_MANIFEST_PATH, input.all),
  }));
  const { manifest: next, summary } = await context.steps.run(
    input.verifyContent ? 'verify-objects' : input.dryRun ? 'plan-uploads' : 'upload-objects',
    () => syncImageAssetsWithSummary({
      entries,
      manifest: current,
      cdnBaseUrl,
      force: input.force,
      dryRun: input.dryRun,
      verifyContent: input.verifyContent,
      environment: context.environment,
      log: (message) => context.log.info(message),
    }),
  );
  return { versions, current, next, summary, diff: next ? diffImageAssetManifestEntries(current, next) : null };
}

/** Writes the full run report and returns its compact counts. */
export async function reportImageSync(run: ImageSyncRun, context: OperationContext, name: string) {
  const artifactPath = await context.artifacts.write(name, `${JSON.stringify({
    versions: run.versions,
    summary: run.summary,
    manifestDiff: run.diff,
  }, null, 2)}\n`);
  return {
    artifactPath,
    data: {
      versions: run.versions,
      sources: run.summary.sourceCount,
      skipped: run.summary.skippedCount,
      uploaded: run.summary.uploadedKeys.length,
      plannedUploads: run.summary.plannedUploadKeys.length,
      failures: run.summary.failures.length,
      manifestEntries: {
        added: run.diff?.added.length ?? 0,
        removed: run.diff?.removed.length ?? 0,
        changed: run.diff?.changed.length ?? 0,
      },
      manifestPath: path.relative(context.repositoryRoot, IMAGE_ASSET_MANIFEST_PATH),
    },
  };
}
