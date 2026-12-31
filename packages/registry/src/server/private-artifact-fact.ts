import 'server-only';

import { packageReleaseEnvironmentSchema, type PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { and, eq } from 'drizzle-orm';
import * as z from 'zod';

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


import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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

type PrivateArtifactFactFailure =
  | 'record_missing'
  | 'kind_unexpected'
  | 'status_unverified'
  | 'store_mismatch'
  | 'store_identity_mismatch'
  | 'pathname_mismatch'
  | 'content_type_mismatch'
  | 'etag_invalid'
  | 'record_invalid'
  | 'content_mismatch';

/** Why the publication ledger does not prove a release's private artifact. */
export class PrivateArtifactFactError extends Error {
  readonly _tag = 'PrivateArtifactFactError';

  constructor(readonly reason: PrivateArtifactFactFailure, options?: ErrorOptions) {
    super('Workshop private artifact fact is unavailable', options);
    this.name = 'PrivateArtifactFactError';
  }
}

/** Reads with one statement, so it needs a query surface and no transaction. */
type PrivateArtifactFactReader = (
  database: Pick<WorkshopDatabaseTransaction, 'select'>,
  input: PrivateArtifactFactInputV1,
) => Promise<PrivateArtifactFactV1>;

type PrivateArtifactLedgerRow = Readonly<
  & Parameters<typeof workshopReleaseArtifactPathname>[0]
  & Record<'kind' | 'status' | 'store' | 'storeIdentity' | 'pathname', string>
  & Record<'contentType' | 'etag', string | null>
>;

/** The first ledger field that does not describe a verified private artifact. */
function ledgerDrift(
  row: PrivateArtifactLedgerRow,
  environment: PackageReleaseEnvironment,
): PrivateArtifactFactFailure | null {
  if (row.kind !== 'artifact') return 'kind_unexpected';
  if (row.status !== 'verified') return 'status_unverified';
  if (row.store !== PUBLICATION_OBJECT_STORAGE.artifact.store) return 'store_mismatch';
  if (row.storeIdentity !== privateStoreIdentityForEnvironment(environment)) return 'store_identity_mismatch';
  if (row.pathname !== workshopReleaseArtifactPathname(row)) return 'pathname_mismatch';
  if (row.contentType !== PUBLICATION_OBJECT_STORAGE.artifact.contentType) return 'content_type_mismatch';
  return publicationEtagSchema.safeParse(row.etag).success ? null : 'etag_invalid';
}

/**
 * Resolves one private object only through the verified publication ledger.
 * A legacy public release or an incomplete/mismatched object fails closed,
 * naming what the ledger lacks.
 */
const selectPrivateArtifactFact = Effect.fn('registry.private-artifact-fact.read')(function* (
  database: Pick<WorkshopDatabaseTransaction, 'select'>,
  input: PrivateArtifactFactInputV1,
): Effect.fn.Return<PrivateArtifactFactV1, unknown> {
  const [row] = yield* portStep(() => database.select({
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
  if (!row) return yield* Effect.fail(new PrivateArtifactFactError('record_missing'));
  const drift = ledgerDrift(row, input.environment);
  if (drift !== null) return yield* Effect.fail(new PrivateArtifactFactError(drift));

  const fact = privateArtifactFactSchemaV1.safeParse({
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
  if (!fact.success) return yield* Effect.fail(new PrivateArtifactFactError('record_invalid', { cause: fact.error }));
  return fact.data;
});

export const readDrizzlePrivateArtifactFact: PrivateArtifactFactReader = (database, input) => (
  runPromise(selectPrivateArtifactFact(database, input))
);
