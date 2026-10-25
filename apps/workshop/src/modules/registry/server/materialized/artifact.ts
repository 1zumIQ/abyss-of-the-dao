import 'server-only';

import { z } from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content';
import {
  WorkshopRegistryError,
} from '@/modules/registry/domain';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  registryArtifactIdentitySchemaV1,
} from '@daoyuan/domain/registry/snapshot';
import { packageIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';

import { createMaterializedRegistryQuery } from './query';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './registry-reader';

const materializedArtifactAdmissionSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifact: registryArtifactIdentitySchemaV1,
});

export type MaterializedArtifactAdmissionV1 = z.infer<
  typeof materializedArtifactAdmissionSchemaV1
>;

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

  return materializedArtifactAdmissionSchemaV1.parse({
    packageId: release.packageId,
    version: release.version,
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      mediaType: release.artifact.mediaType,
    },
  });
}

/**
 * Reads current exactly once and keeps every redirect fact on that snapshot.
 * Unlike read-only SSR, an install redirect must never outlive its descriptor.
 */
export function createMaterializedArtifactAdmissionLoader(
  options: MaterializedArtifactRedirectLoaderOptions,
): MaterializedArtifactAdmissionLoader {
  const now = options.now ?? Date.now;

  return async (input) => {
    const snapshot = await options.loadSnapshot();
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    return projectMaterializedArtifactAdmission(snapshot, input);
  };
}
