import 'server-only';

import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  WorkshopRegistryError,
  assertRegistrySnapshotDescriptorFreshAtV1,
  registryArtifactIdentitySchemaV1,
} from '@/modules/registry/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';

import { createMaterializedRegistryQuery } from './materialized-query';
import type {
  MaterializedRegistryReader,
  MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

export const materializedArtifactRedirectSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifact: registryArtifactIdentitySchemaV1,
  location: z.url().startsWith('https://').max(2_048),
});

export type MaterializedArtifactRedirectV1 = z.infer<
  typeof materializedArtifactRedirectSchemaV1
>;

export type MaterializedArtifactRedirectInputV1 = Readonly<{
  packageId: string;
  version: string;
}>;

export type MaterializedArtifactRedirectLoader = (
  input: MaterializedArtifactRedirectInputV1,
) => Promise<MaterializedArtifactRedirectV1>;

export type MaterializedArtifactRedirectLoaderOptions = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  now?: () => number;
}>;

function unavailableRelease(): WorkshopRegistryError {
  return new WorkshopRegistryError(
    'RELEASE_NOT_FOUND',
    'release does not expose an installable artifact',
  );
}

function resolveAuthenticatedArtifactUrl(
  snapshot: MaterializedRegistrySnapshot,
  pathname: string,
): string {
  const expected = `${snapshot.descriptor.contentBaseUrl}${pathname}`;
  const resolved = new URL(pathname, snapshot.descriptor.contentBaseUrl).toString();
  if (resolved !== expected) {
    throw new TypeError('Materialized artifact locator escaped its content origin');
  }
  return resolved;
}

/**
 * Projects the compatibility redirect from one already verified Registry
 * generation. Yanked releases remain exact-addressable elsewhere, but their
 * artifact shape has no pathname and therefore cannot produce a redirect.
 */
export function projectMaterializedArtifactRedirect(
  snapshot: MaterializedRegistrySnapshot,
  input: MaterializedArtifactRedirectInputV1,
): MaterializedArtifactRedirectV1 {
  const release = createMaterializedRegistryQuery(snapshot).getExactRelease(
    input.packageId,
    input.version,
  );
  if (release.availability !== 'available') throw unavailableRelease();

  return materializedArtifactRedirectSchemaV1.parse({
    packageId: release.packageId,
    version: release.version,
    artifact: {
      sha256: release.artifact.sha256,
      byteLength: release.artifact.byteLength,
      mediaType: release.artifact.mediaType,
    },
    location: resolveAuthenticatedArtifactUrl(
      snapshot,
      release.artifact.pathname,
    ),
  });
}

/**
 * Reads current exactly once and keeps every redirect fact on that snapshot.
 * Unlike read-only SSR, an install redirect must never outlive its descriptor.
 */
export function createMaterializedArtifactRedirectLoader(
  options: MaterializedArtifactRedirectLoaderOptions,
): MaterializedArtifactRedirectLoader {
  const now = options.now ?? Date.now;

  return async (input) => {
    const snapshot = await options.loadSnapshot();
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now());
    return projectMaterializedArtifactRedirect(snapshot, input);
  };
}
