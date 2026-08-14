import 'server-only';

import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { packageIdSchemaV1 } from '@/modules/resolution/domain';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopReleasePublicationObjects,
} from '@/platform/database/schema';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import { dymodKeyIdSchema, packageVersionSchema } from '@/modules/content/domain';
import {
  REGISTRY_ARTIFACT_MEDIA_TYPE,
  registryArtifactIdentitySchemaV1,
  registryArtifactPathnameSchemaV1,
  type RegistryArtifactIdentityV1,
} from '@/modules/registry/domain';

const privatePublicationStoreIdentitySchema = z.enum([
  'workshop-blob-private',
  'workshop-preview-blob-private',
]);
const PRIVATE_ARTIFACT_STORAGE_CONTENT_TYPE =
  'application/octet-stream' as const;
const publicationEtagReadSchema = z.string()
  .min(1)
  .max(1_024)
  .regex(/^[\u0021-\u007e]+$/u);

export const privateArtifactFactSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  environment: z.enum(['preview', 'production']),
  storeIdentity: privatePublicationStoreIdentitySchema,
  pathname: registryArtifactPathnameSchemaV1,
  etag: publicationEtagReadSchema,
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
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    environment: workshopPackageReleases.environment,
    artifactStore: workshopReleasePublicationObjects.store,
    artifactStoreIdentity: workshopReleasePublicationObjects.storeIdentity,
    artifactPathname: workshopReleasePublicationObjects.pathname,
    artifactEtag: workshopReleasePublicationObjects.etag,
    artifactSha256: workshopReleasePublicationObjects.sha256,
    artifactByteLength: workshopReleasePublicationObjects.byteLength,
    artifactContentType: workshopReleasePublicationObjects.contentType,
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
  )).limit(1);
  if (!row) return null;

  const expectedStoreIdentity = input.environment === 'production'
    ? 'workshop-blob-private'
    : 'workshop-preview-blob-private';
  const expectedPathname = registryArtifactPathnameSchemaV1.parse(
    `packages/${row.packageRecordId}/releases/${row.version}/artifact.dymod`,
  );
  if (
    row.artifactSha256 === null
    || row.artifactByteLength === null
    || row.artifactContentType === null
    || row.artifactEtag === null
    ||
    row.artifactStore !== 'private'
    || row.artifactStoreIdentity !== expectedStoreIdentity
    || row.artifactPathname !== expectedPathname
    || row.artifactContentType !== PRIVATE_ARTIFACT_STORAGE_CONTENT_TYPE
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
      mediaType: REGISTRY_ARTIFACT_MEDIA_TYPE,
    } satisfies RegistryArtifactIdentityV1,
    signingKeyId: row.signingKeyId,
  });
};
