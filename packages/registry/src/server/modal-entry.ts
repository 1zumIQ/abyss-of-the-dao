import 'server-only';

import { projectMaterializedArtifactAdmission } from './materialized/artifact';
import { assertRegistrySnapshotDescriptorFreshAtV1 } from '@daoyuan/domain/registry/snapshot';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';

import { decodeWorkshopPreviewRouteParams, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import {
  type WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';

import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import {
  indexReleaseImages,
  projectWorkshopModalAsset,
} from '@daoyuan/registry/domain/modal-entry-presentation';
import { projectOrderedReleaseAssets } from '@daoyuan/registry/domain/release-document-presentation';
import type {
  loadVerifiedMaterializedReleaseDocument,
} from './materialized/release-document';
import type { WorkshopMaterializedRegistryRuntime } from './materialized/read-runtime';
import type { MaterializedRegistrySnapshot } from './materialized/registry-reader';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { portStep } from '@daoyuan/effect-kit/ports';

type WorkshopModalEntryProjection = Readonly<{
  asset: WorkshopModalAssetEnvelopeV4;
  packageId: string;
  version: string;
  entryId: string;
}>;

export type WorkshopModalEntryDependencies = Readonly<{
  loadSnapshot: () => Promise<MaterializedRegistrySnapshot>;
  getRuntime: () => Pick<WorkshopMaterializedRegistryRuntime, 'fetchReleaseDocumentBytes'>;
  loadVerified: typeof loadVerifiedMaterializedReleaseDocument;
  now?: () => number;
}>;

const isMissingRelease = (error: unknown): error is WorkshopRegistryError => (
  error instanceof WorkshopRegistryError
  && (error.code === 'PACKAGE_NOT_FOUND' || error.code === 'RELEASE_NOT_FOUND')
);

const loadModalEntry = Effect.fn('registry.modal-entry.load')(function* (
  params: WorkshopModalEntryRouteParams,
  dependencies: WorkshopModalEntryDependencies,
): Effect.fn.Return<WorkshopModalEntryProjection | null, unknown> {
  const identities = decodeWorkshopPreviewRouteParams(params);
  if (!identities) return null;

  return yield* Effect.gen(function* () {
    const snapshot = yield* portStep(() => dependencies.loadSnapshot());
    const now = dependencies.now ?? Date.now;
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    projectMaterializedArtifactAdmission(snapshot, identities);
    const runtime = dependencies.getRuntime();
    const verified = yield* portStep(() => dependencies.loadVerified(
      snapshot,
      identities.packageId,
      identities.version,
      runtime.fetchReleaseDocumentBytes,
    ));
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    const entry = verified.document.entries[identities.entryId];
    // Only Worldbook and Character additions have a modal asset; a replacement has no body.
    if (!entry || isWorkshopReplacementEntry(entry) || !isWorkshopEntityEntry(entry)) return null;

    return Object.freeze({
      ...identities,
      asset: projectWorkshopModalAsset(
        indexReleaseImages(projectOrderedReleaseAssets(snapshot.descriptor.contentBaseUrl, verified.document)),
        identities.packageId,
        identities.version,
        entry,
        identities.entryId,
      ),
    });
  }).pipe(
    Effect.catchDefect(Effect.fail),
    // A package or release the current Index no longer has is a missing modal, not a failure.
    Effect.catchIf(isMissingRelease, () => Effect.succeed(null)),
  );
});

export function loadWorkshopModalEntryWithDependencies(
  params: WorkshopModalEntryRouteParams,
  dependencies: WorkshopModalEntryDependencies,
): Promise<WorkshopModalEntryProjection | null> {
  return runServerEffect(loadModalEntry(params, dependencies));
}
