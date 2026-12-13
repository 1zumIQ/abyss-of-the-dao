import 'server-only';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
} from '@daoyuan/domain/registry/snapshot';
import type { RegistryArtifactIdentityV1 } from '@daoyuan/domain/registry/snapshot';

import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { createMaterializedRegistryQuery } from './query';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './registry-reader';

export type MaterializedArtifactAdmissionV1 = Readonly<{
  packageId: string;
  version: string;
  artifact: RegistryArtifactIdentityV1;
}>;

type MaterializedArtifactRedirectInputV1 = Readonly<{
  packageId: string;
  version: string;
}>;

export type MaterializedArtifactAdmissionLoader = (
  input: MaterializedArtifactRedirectInputV1,
) => Promise<MaterializedArtifactAdmissionV1>;

type MaterializedArtifactRedirectLoaderOptions = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  now?: () => number;
}>;

function unavailableRelease(): WorkshopRegistryError {
  return new WorkshopRegistryError(
    'RELEASE_NOT_FOUND',
    'release does not expose an installable artifact',
  );
}

/**
 * Projects current installability and immutable artifact identity from one
 * already verified Registry generation. Private storage facts intentionally
 * do not exist in the public snapshot.
 */
export function projectMaterializedArtifactAdmission(
  snapshot: MaterializedRegistrySnapshot,
  input: MaterializedArtifactRedirectInputV1,
): MaterializedArtifactAdmissionV1 {
  const release = createMaterializedRegistryQuery(snapshot).getExactRelease(
    input.packageId,
    input.version,
  );
  if (release.availability !== 'available') throw unavailableRelease();

  return {
    packageId: release.packageId,
    version: release.version,
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      mediaType: release.artifact.mediaType,
    },
  };
}

/**
 * Reads current exactly once and keeps every redirect fact on that snapshot.
 * Unlike read-only SSR, an install redirect must never outlive its descriptor.
 */
export function createMaterializedArtifactAdmissionLoader(
  options: MaterializedArtifactRedirectLoaderOptions,
): MaterializedArtifactAdmissionLoader {
  const now = options.now ?? Date.now;

  return (input) => runServerEffect(Effect.tryPromise({
    try: () => options.loadSnapshot(),
    catch: (cause) => cause,
  }).pipe(
    Effect.map((snapshot) => {
      assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
      return projectMaterializedArtifactAdmission(snapshot, input);
    }),
    Effect.catchDefect(Effect.fail),
    Effect.withSpan('registry.materialized.artifact-admission'),
  ));
}
