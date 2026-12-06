import { createHash } from 'node:crypto';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import { submissionContentCodec, type SubmissionContentData } from '@daoyuan/domain/submission/content';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { publicationBuildCodec, publicationObjectLedgerSchema } from '@daoyuan/publication/domain';
import { publicationBuildPlanCodec, type FrozenPublicationPlan } from '@daoyuan/publication/domain/build-plan';
import { releaseArtifactPathname } from '@daoyuan/publication/domain/shared';
import type { PublicationFinalizationRead } from '@daoyuan/publication/server/persistence';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

export function canonicalIdentity(value: unknown) {
  const json = requireCanonicalJson(value);
  return { hash: createHash('sha256').update(json).digest('hex'), bytes: Buffer.byteLength(json) };
}

export function finalizationSubmission(content: SubmissionContentData): PublicationFinalizationRead['submissionContent'] {
  const data = createStoredSubmissionContent(content).content;
  const envelope = submissionContentCodec.encode(data);
  const { hash, bytes } = canonicalIdentity(envelope);
  return { data, envelope, hash, payloadBytes: bytes };
}

export function createFinalizationFixture(input: {
  plan: FrozenPublicationPlan;
  buildId: string;
  manifest: unknown;
  submissionContent: PublicationFinalizationRead['submissionContent'];
  assets: PublicationFinalizationRead['assets'];
  artifactObjectId: string;
  artifact: { sha256: string; byteLength: number };
  inventoryHash: string;
  privateOrigin: string;
  etag: string;
  writtenAt: string;
  verifiedAt: string;
  builtAt: string;
}): PublicationFinalizationRead {
  const { plan, assets, artifactObjectId, inventoryHash } = input;
  const { releasePublicationId, packageRecordId, packageId, version } = plan.sourceLineage;
  const buildPlan = publicationBuildPlanCodec.encode(plan);
  const buildPlanHash = canonicalIdentity(buildPlan).hash;
  const manifestIdentity = canonicalIdentity(input.manifest);
  const data = publicationBuildCodec.currentSchema.shape.data.parse({
    buildId: input.buildId,
    releasePublicationId,
    buildPlan,
    buildPlanHash,
    buildProfileHash: canonicalIdentity(plan.buildProfile).hash,
    objectInventoryHash: inventoryHash,
    artifactObjectId,
    assetObjectIds: assets.map(asset => asset.objectId),
    signedManifest: {
      manifest: input.manifest,
      sha256: manifestIdentity.hash,
      byteLength: manifestIdentity.bytes,
      signature: { algorithm: 'Ed25519', keyId: plan.keyId, trustDomain: plan.trustDomain },
    },
    artifact: input.artifact,
    verification: 'hostile_reader_verified',
    builtAt: input.builtAt,
  });
  const envelope = publicationBuildCodec.encode(data);
  const pathname = releaseArtifactPathname(packageRecordId, version);
  const object = { kind: 'artifact' as const, ...input.artifact };
  const artifact = publicationObjectLedgerSchema.parse({
    objectId: artifactObjectId,
    releasePublicationId,
    ordinal: assets.length,
    buildPlanHash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId, packageId, version },
    environment: plan.environment,
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    publicOrigin: plan.publicOrigin,
    pathname,
    object,
    status: 'verified',
    destination: {
      store: 'private',
      url: `${input.privateOrigin}/${pathname}`,
      etag: input.etag,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    },
    createdAt: plan.frozenAt,
    writtenAt: input.writtenAt,
    updatedAt: input.verifiedAt,
    verifiedAt: input.verifiedAt,
  });
  if (artifact.status !== 'verified') throw new Error('Expected a verified artifact');
  return {
    build: { data, envelope, hash: canonicalIdentity(envelope).hash },
    submissionContent: input.submissionContent,
    artifact: { ...artifact, object },
    assets,
    relationPackageRecords: {},
  };
}
