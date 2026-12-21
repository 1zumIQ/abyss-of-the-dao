import path from 'node:path';

import { blocked } from '@daoyuan/cli/operation';

import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import type { CapabilityContext, inProvision } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { step } from '../../../kernel/step';

type ImagesContext = CapabilityContext<ReturnType<typeof inProvision<'images'>>>;

function requireAssetOrigin(context: ImagesContext): string {
  const origin = context.environment.DAOYUAN_ASSET_ORIGIN?.trim();
  if (!origin) {
    throw blocked('DAOYUAN_ASSET_ORIGIN is required for image synchronization', { missing: ['DAOYUAN_ASSET_ORIGIN'] });
  }
  return origin;
}

/** Reads the selected sources and the checked-in manifest, then runs the sync engine. */
export const runImageSync = Effect.fn('ops-cli.assets.run-image-sync')(function* (
  input: Readonly<{ versions?: readonly string[]; all: boolean; force: boolean; dryRun: boolean; verifyContent: boolean }>,
  context: ImagesContext,
) {
  const images = context.subject.provision;
  const versions = images.selectVersions(input);
  const cdnBaseUrl = requireAssetOrigin(context);
  const { entries, current } = yield* step(context, 'read-catalog', Effect.sync(() => images.readCatalog(versions)));
  const action = input.verifyContent ? 'verify-objects' : input.dryRun ? 'plan-uploads' : 'apply-uploads';
  const { manifest, summary } = yield* step(context, action, portStep(() => images.sync({
    entries,
    current,
    cdnBaseUrl,
    force: input.force,
    dryRun: input.dryRun,
    verifyContent: input.verifyContent,
  }, provisionContext(context))));
  return { versions, manifest, summary, diff: manifest === null ? null : images.diff(current, manifest) };
});

type ImageSyncRun = Effect.Success<ReturnType<typeof runImageSync>>;

/** Writes the full run report and returns its compact counts. */
export const reportImageSync = Effect.fn('ops-cli.assets.report-image-sync')(function* (run: ImageSyncRun, context: ImagesContext, name: string) {
  const artifactPath = yield* awaitPort(context.artifacts.writeJson(name, {
    versions: run.versions,
    summary: run.summary,
    manifestDiff: run.diff,
  }));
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
});
