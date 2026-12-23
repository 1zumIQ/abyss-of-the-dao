import 'server-only';

import { publicReleaseArtifactUrl } from '@daoyuan/registry/domain/contracts';
import { RegistryPackageNotFound, RegistryReleaseNotFound } from '@daoyuan/registry/domain/errors';
import { findVisiblePackage, findVisibleRelease } from '@daoyuan/registry/domain/visible-release';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
} from '@daoyuan/domain/registry/snapshot';
import type { RegistryArtifactIdentityV1 } from '@daoyuan/domain/registry/snapshot';
import { runPromise } from '@daoyuan/effect-kit/run';

import * as Effect from 'effect/Effect';


import { PrivateArtifactFactError, type PrivateArtifactFactV1 } from '../private-artifact-fact';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './registry-reader';

export type MaterializedArtifactAdmissionV1 = Readonly<{
  packageId: string;
  version: string;
  artifact: RegistryArtifactIdentityV1;
}>;

/** The private object, once it is the release the Registry admits; a download and its readiness probe agree. */
export function requireAdmittedArtifactFact(
  admission: MaterializedArtifactAdmissionV1,
  fact: PrivateArtifactFactV1,
): Effect.Effect<PrivateArtifactFactV1, PrivateArtifactFactError> {
  return admission.packageId === fact.packageId
    && admission.version === fact.version
    && admission.artifact.sha256 === fact.artifact.sha256
    && admission.artifact.byteLength === fact.artifact.byteLength
    && admission.artifact.mediaType === fact.artifact.mediaType
    ? Effect.succeed(fact)
    : Effect.fail(new PrivateArtifactFactError('content_mismatch'));
}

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

/**
 * Projects current installability and immutable artifact identity from one
 * already verified Registry generation. Private storage facts intentionally
 * do not exist in the public snapshot.
 */
function projectMaterializedArtifactAdmission(
  snapshot: MaterializedRegistrySnapshot,
  input: MaterializedArtifactRedirectInputV1,
): MaterializedArtifactAdmissionV1 {
  const workshopPackage = findVisiblePackage(snapshot.index, input.packageId);
  if (workshopPackage === null) throw new RegistryPackageNotFound();
  const release = findVisibleRelease(workshopPackage, input.version, 'available');
  if (release === null) throw new RegistryReleaseNotFound();
  // A release whose download path exceeds the public limit cannot be offered.
  publicReleaseArtifactUrl({ packageId: workshopPackage.packageId, ...release });

  return {
    packageId: workshopPackage.packageId,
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

  return (input) => runPromise(Effect.tryPromise({
    try: () => options.loadSnapshot(),
    catch: (cause) => cause,
  }).pipe(
    Effect.flatMap((snapshot) => Effect.try({
      try: () => {
        assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
        return projectMaterializedArtifactAdmission(snapshot, input);
      },
      catch: (cause) => cause,
    })),
    Effect.withSpan('registry.materialized.artifact-admission'),
  ));
}
