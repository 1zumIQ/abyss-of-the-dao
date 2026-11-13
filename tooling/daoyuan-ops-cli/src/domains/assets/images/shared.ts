import path from 'node:path';

import { blocked } from '@daoyuan/cli/operation';

import type { ImageSyncSummary, ImagesProvision } from '@daoyuan/app-manifest/provisions';
import type { CapabilityContext, inProvision } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';

type ImagesContext = CapabilityContext<ReturnType<typeof inProvision<'images'>>>;

export type ImageManifestDiff = ReturnType<ImagesProvision['diff']>;

function requireAssetOrigin(context: ImagesContext): string {
  const origin = context.environment.DAOYUAN_ASSET_ORIGIN?.trim();
  if (!origin) {
    throw blocked('DAOYUAN_ASSET_ORIGIN is required for image synchronization', { missing: ['DAOYUAN_ASSET_ORIGIN'] });
  }
  return origin;
}

export type ImageSyncRun = Readonly<{
  versions: readonly string[];
  next: unknown;
  summary: ImageSyncSummary;
  diff: ImageManifestDiff | null;
}>;

/** Reads the selected sources and the checked-in manifest, then runs the sync engine. */
export async function runImageSync(
  input: Readonly<{ versions?: readonly string[]; all: boolean; force: boolean; dryRun: boolean; verifyContent: boolean }>,
  context: ImagesContext,
): Promise<ImageSyncRun> {
  const images = context.subject.provision;
  const versions = images.selectVersions(input);
  const cdnBaseUrl = requireAssetOrigin(context);
  const { entries, current } = await context.steps.run('read-catalog', async () => images.readCatalog(versions, input.all));
  const { manifest: next, summary } = await context.steps.run(
    input.verifyContent ? 'verify-objects' : input.dryRun ? 'plan-uploads' : 'apply-uploads',
    () => images.sync({
      entries,
      current,
      cdnBaseUrl,
      force: input.force,
      dryRun: input.dryRun,
      verifyContent: input.verifyContent,
    }, provisionContext(context)),
  );
  return { versions, next, summary, diff: next ? images.diff(current, next) : null };
}

/** Writes the full run report and returns its compact counts. */
export async function reportImageSync(run: ImageSyncRun, context: ImagesContext, name: string) {
  const artifactPath = await context.artifacts.writeJson(name, {
    versions: run.versions,
    summary: run.summary,
    manifestDiff: run.diff,
  });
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
      manifestPath: path.relative(context.repositoryRoot, context.subject.provision.manifestPath),
    },
  };
}
