import { runPromise } from '@daoyuan/effect-kit/run';
import { buildPublicationArtifact } from '@daoyuan/publication/server/artifact-builder';
import { publicationCanonicalIdentity } from '@daoyuan/publication/server/canonical';
import { createLargePublicationArtifactTestFixture } from '@daoyuan/publication/testing/artifact-fixtures';
import { publicationBuildCodec, publicationObjectLedgerSchema } from '@daoyuan/publication/domain';
import { releaseArtifactPathname, publicationObjectUrl } from '@daoyuan/publication/domain/shared';
import type { PublicationFinalizationRead } from '@daoyuan/publication/server/persistence';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';

/** Real signed build and verified publication ledgers, shared by Node/workerd probes. */
export async function createLargePublicationRead(shape: Parameters<typeof createLargePublicationArtifactTestFixture>[0]) {
  const input = createLargePublicationArtifactTestFixture(shape);
  const built = await runPromise(buildPublicationArtifact(input));
  const plan = input.buildPlan.data;
  const lineage = plan.sourceLineage;
  const builtAt = '2026-07-20T00:00:00.000Z';
  const inventoryHash = '5'.repeat(64);
  const assetObjectId = '01890d57-02d8-7cc1-98a1-00000000c001';
  const artifactObjectId = '01890d57-02d8-7cc1-98a1-00000000c002';
  const common = {
    releasePublicationId: lineage.releasePublicationId,
    buildPlanHash: input.buildPlan.hash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: lineage.packageRecordId, packageId: lineage.packageId, version: lineage.version },
    environment: plan.environment, publicOrigin: plan.publicOrigin, status: 'verified',
    createdAt: builtAt, updatedAt: builtAt, writtenAt: builtAt, verifiedAt: builtAt,
  };
  const asset = input.assets[0]!;
  const assetUrl = publicationObjectUrl(plan.publicOrigin, asset.pathname);
  const assetLedger = publicationObjectLedgerSchema.parse({
    ...common, objectId: assetObjectId, ordinal: 0,
    store: 'public', storeIdentity: plan.publicStoreIdentity, pathname: asset.pathname,
    object: { kind: 'asset', assetId: asset.assetId, ...asset.metadata },
    destination: { store: 'public', url: assetUrl, downloadUrl: `${assetUrl}?download=1`, etag: 'asset', contentType: 'image/webp' },
  });
  const pathname = releaseArtifactPathname(lineage.packageRecordId, lineage.version);
  const artifactLedger = publicationObjectLedgerSchema.parse({
    ...common, objectId: artifactObjectId, ordinal: 1,
    store: 'private', storeIdentity: 'workshop-preview-blob-private', pathname,
    object: { kind: 'artifact', sha256: built.artifactSha256, byteLength: built.artifactByteLength },
    destination: { store: 'private', url: `https://private.example/${pathname}`, etag: 'artifact', contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
  });
  const envelope = publicationBuildCodec.encode({
    buildId: '01890d57-02d8-7cc1-98a1-00000000c003',
    releasePublicationId: lineage.releasePublicationId,
    buildPlan: input.buildPlan.envelope, buildPlanHash: input.buildPlan.hash,
    buildProfileHash: publicationCanonicalIdentity(plan.buildProfile).sha256,
    objectInventoryHash: inventoryHash, artifactObjectId, assetObjectIds: [assetObjectId],
    signedManifest: {
      manifest: built.manifest, sha256: built.manifestSha256, byteLength: built.manifestByteLength,
      signature: { algorithm: 'Ed25519', keyId: plan.keyId, trustDomain: plan.trustDomain },
    },
    artifact: { sha256: built.artifactSha256, byteLength: built.artifactByteLength },
    verification: 'hostile_reader_verified', builtAt,
  });
  const read: PublicationFinalizationRead = {
    build: { envelope, data: publicationBuildCodec.decode(envelope).data, hash: publicationCanonicalIdentity(envelope).sha256 },
    submissionContent: input.submissionContent,
    artifact: artifactLedger as PublicationFinalizationRead['artifact'],
    assets: [assetLedger as PublicationFinalizationRead['assets'][number]],
    relationPackageRecords: {},
  };
  return { read, bytes: built.sharedArtifactBody, signatureVerifier: input.signatureVerifier };
}
