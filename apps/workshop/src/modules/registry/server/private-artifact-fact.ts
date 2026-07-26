import 'server-only';

import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  privateStoreIdentityForEnvironment,
  publicationEtagSchema,
  publicationObjectPathnameSchema,
  publicationPrivateStoreIdentitySchema,
  releaseArtifactPathname,
} from '@/modules/publication/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';
import {
  workshopPackageReleases,
  workshopReleasePublicationObjects,
} from '@/platform/database/schema';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import { dymodKeyIdSchema, packageVersionSchema } from '@/modules/content/domain';
import {
  registryArtifactIdentitySchemaV1,
  type RegistryArtifactIdentityV1,
} from '@/modules/registry/domain';

export const privateArtifactFactSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  environment: z.enum(['preview', 'production']),
  storeIdentity: publicationPrivateStoreIdentitySchema,
  pathname: publicationObjectPathnameSchema,
  etag: publicationEtagSchema,
  artifact: registryArtifactIdentitySchemaV1,
  signingKeyId: dymodKeyIdSchema,
});

export type PrivateArtifactFactV1 = z.infer<typeof privateArtifactFactSchemaV1>;

export type PrivateArtifactFactInputV1 = Readonly<{
  packageId: string;
  version: string;
  environment: 'preview' | 'production';
}>;

export type PrivateArtifactFactReader = (
  transaction: WorkshopDatabaseTransaction,
  input: PrivateArtifactFactInputV1,
) => Promise<PrivateArtifactFactV1 | null>;

/**
 * Resolves one private object only through the verified publication ledger.
 * A legacy public release or an incomplete/mismatched object fails closed.
 */
export const readDrizzlePrivateArtifactFact: PrivateArtifactFactReader = async (
  transaction,
  input,
) => {
  const [row] = await transaction.select({
    packageRecordId: workshopPackageReleases.packageRecordId,
    packageId: workshopPackageReleases.packageId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    artifactStore: workshopPackageReleases.artifactStore,
    artifactStoreIdentity: workshopPackageReleases.artifactStoreIdentity,
    artifactPathname: workshopPackageReleases.artifactPathname,
    artifactEtag: workshopPackageReleases.artifactEtag,
    artifactSha256: workshopPackageReleases.artifactSha256,
    artifactByteLength: workshopPackageReleases.artifactByteLength,
    artifactContentType: workshopPackageReleases.artifactContentType,
    signingKeyId: workshopPackageReleases.signingKeyId,
    ledgerStore: workshopReleasePublicationObjects.store,
    ledgerStoreIdentity: workshopReleasePublicationObjects.storeIdentity,
    ledgerPathname: workshopReleasePublicationObjects.pathname,
    ledgerEtag: workshopReleasePublicationObjects.etag,
    ledgerSha256: workshopReleasePublicationObjects.sha256,
    ledgerByteLength: workshopReleasePublicationObjects.byteLength,
    ledgerContentType: workshopReleasePublicationObjects.contentType,
    ledgerStatus: workshopReleasePublicationObjects.status,
    ledgerKind: workshopReleasePublicationObjects.kind,
  }).from(workshopPackageReleases).innerJoin(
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
    eq(workshopPackageReleases.packageId, input.packageId),
    eq(workshopPackageReleases.version, input.version),
    eq(workshopPackageReleases.environment, input.environment),
  )).limit(1);
  if (!row) return null;

  const expectedStoreIdentity = privateStoreIdentityForEnvironment(input.environment);
  const expectedPathname = releaseArtifactPathname(row.packageRecordId, row.version);
  if (
    row.artifactStore !== 'private'
    || row.artifactStoreIdentity !== expectedStoreIdentity
    || row.artifactPathname !== expectedPathname
    || row.artifactContentType !== PUBLICATION_ARTIFACT_CONTENT_TYPE
    || row.ledgerStore !== 'private'
    || row.ledgerStoreIdentity !== row.artifactStoreIdentity
    || row.ledgerPathname !== row.artifactPathname
    || row.ledgerEtag !== row.artifactEtag
    || row.ledgerSha256 !== row.artifactSha256
    || row.ledgerByteLength !== row.artifactByteLength
    || row.ledgerContentType !== row.artifactContentType
    || row.ledgerStatus !== 'verified'
    || row.ledgerKind !== 'artifact'
  ) return null;

  return privateArtifactFactSchemaV1.parse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    version: row.version,
    environment: row.environment,
    storeIdentity: row.artifactStoreIdentity,
    pathname: row.artifactPathname,
    etag: row.artifactEtag,
    artifact: {
      sha256: row.artifactSha256,
      byteLength: row.artifactByteLength,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    } satisfies RegistryArtifactIdentityV1,
    signingKeyId: row.signingKeyId,
  });
};
