import 'server-only';

import { packageReleaseEnvironmentSchema, type PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { workshopReleaseArtifactPathname } from '@daoyuan/content/workshop-identity/release-object-pathname';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { dymodKeyIdSchema, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  registryArtifactIdentitySchemaV1,
  registryArtifactPathnameSchemaV1,
  type RegistryArtifactIdentityV1,
} from '@daoyuan/domain/registry/snapshot';
import {
  PUBLICATION_OBJECT_STORAGE,
  privateStoreIdentityForEnvironment,
  publicationEtagSchema,
} from '@daoyuan/publication/domain/shared';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { portStep } from '@daoyuan/effect-kit/ports';

const privateArtifactFactSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  environment: packageReleaseEnvironmentSchema,
  pathname: registryArtifactPathnameSchemaV1,
  artifact: registryArtifactIdentitySchemaV1,
  signingKeyId: dymodKeyIdSchema,
});

export type PrivateArtifactFactV1 = z.infer<typeof privateArtifactFactSchemaV1>;

type PrivateArtifactFactInputV1 = Readonly<{
  packageId: string;
  version: string;
  environment: PackageReleaseEnvironment;
}>;

type PrivateArtifactFactReader = (
  transaction: WorkshopDatabaseTransaction,
  input: PrivateArtifactFactInputV1,
) => Promise<PrivateArtifactFactV1 | null>;

/**
 * Resolves one private object only through the verified publication ledger.
 * A legacy public release or an incomplete/mismatched object fails closed.
 */
const selectPrivateArtifactFact = Effect.fn('registry.private-artifact-fact.read')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: PrivateArtifactFactInputV1,
): Effect.fn.Return<PrivateArtifactFactV1 | null, unknown> {
  const [row] = yield* portStep(() => transaction.select({
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    signingKeyId: workshopPackageReleases.signingKeyId,
    kind: workshopReleasePublicationObjects.kind,
    status: workshopReleasePublicationObjects.status,
    store: workshopReleasePublicationObjects.store,
    storeIdentity: workshopReleasePublicationObjects.storeIdentity,
    pathname: workshopReleasePublicationObjects.pathname,
    etag: workshopReleasePublicationObjects.etag,
    sha256: workshopReleasePublicationObjects.sha256,
    byteLength: workshopReleasePublicationObjects.byteLength,
    contentType: workshopReleasePublicationObjects.contentType,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageReleases.packageRecordId,
    ),
  ).innerJoin(
    workshopReleasePublicationObjects,
    and(
      eq(
        workshopReleasePublicationObjects.releasePublicationId,
        workshopPackageReleases.releasePublicationId,
      ),
      eq(
        workshopReleasePublicationObjects.objectId,
        workshopPackageReleases.artifactObjectId,
      ),
    ),
  ).where(and(
    eq(workshopPackages.packageId, input.packageId),
    eq(workshopPackageReleases.version, input.version),
    eq(workshopPackageReleases.environment, input.environment),
  )).limit(1));
  if (!row) return null;

  if (
    row.kind !== 'artifact'
    || row.status !== 'verified'
    || row.store !== PUBLICATION_OBJECT_STORAGE.artifact.store
    || row.storeIdentity !== privateStoreIdentityForEnvironment(input.environment)
    || row.pathname !== workshopReleaseArtifactPathname(row)
    || row.contentType !== PUBLICATION_OBJECT_STORAGE.artifact.contentType
    || !publicationEtagSchema.safeParse(row.etag).success
  ) return null;

  return privateArtifactFactSchemaV1.parse({
    packageId: row.packageId,
    version: row.version,
    environment: row.environment,
    pathname: row.pathname,
    artifact: {
      sha256: row.sha256,
      byteLength: row.byteLength,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    } satisfies RegistryArtifactIdentityV1,
    signingKeyId: row.signingKeyId,
  });
}, Effect.catchDefect(Effect.fail));

export const readDrizzlePrivateArtifactFact: PrivateArtifactFactReader = (transaction, input) => (
  runServerEffect(selectPrivateArtifactFact(transaction, input))
);
