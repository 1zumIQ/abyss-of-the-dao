import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@/modules/dymod/domain';
import {
  createDymodTestBuild,
  createDymodTestWorldbook,
  dymodTestEntryId,
  dymodTestPackageRecordId,
  dymodTestSigningKeyId,
} from '@/modules/dymod/server';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
} from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  submissionContentDataSchemaV1,
} from '@/modules/validation/domain';

import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlanV2,
} from '@/modules/publication/domain';
import {
  buildPublicationArtifact,
  PublicationArtifactInputError,
} from './artifact-builder';

const hash = (value: unknown) => createHash('sha256')
  .update(requireCanonicalJson(value), 'utf8')
  .digest('hex');
const payloadBytes = (value: unknown) => Buffer.byteLength(
  requireCanonicalJson(value),
  'utf8',
);
const coverAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab8';
const coverSha256 = '4'.repeat(64);

function verifiedBuildPlan(data: FrozenPublicationPlanV2) {
  const envelope = publicationBuildPlanCodec.encode(data);
  return Object.freeze({ data, envelope, hash: hash(envelope) });
}

function verifiedSubmissionContent(data: ReturnType<typeof submissionContentDataSchemaV1.parse>) {
  const envelope = submissionContentCodec.encode(data);
  return Object.freeze({
    data,
    envelope,
    hash: hash(envelope),
    payloadBytes: payloadBytes(envelope),
  });
}

function fixture() {
  const dymod = createDymodTestBuild();
  const content = submissionContentDataSchemaV1.parse({
    package: dymod.packageIdentity,
    summary: 'Snow package',
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [dymodTestEntryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow',
          worldbook: createDymodTestWorldbook(),
          images: [],
        },
      },
    },
    ordering: {
      worldbookOrder: [dymodTestEntryId],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  const catalog = dymod.options.verificationContext.trustedCatalog;
  const buildPlan: FrozenPublicationPlanV2 = {
    configuration: 'configured',
    plannedReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab7',
    sourceLineage: {
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      approvalDecisionId: '01890d57-02d8-7cc1-98a1-123456789ab2',
      submissionId: '01890d57-02d8-7cc1-98a1-123456789ab3',
      packageRecordId: dymodTestPackageRecordId,
      workItemId: '01890d57-02d8-7cc1-98a1-123456789ab4',
      snapshotId: '01890d57-02d8-7cc1-98a1-123456789ab5',
      snapshotHash: '1'.repeat(64),
      validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab6',
      rulesetVersion: 'workshop-validation-v1',
      rulesetManifestHash: '2'.repeat(64),
      reportHash: '3'.repeat(64),
      contentHash: hash(submissionContentCodec.encode(content)),
      packageId: dymod.packageIdentity.id,
      version: dymod.packageIdentity.version,
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: dymodTestSigningKeyId,
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: dymod.options.verificationContext.publicBlobOrigin,
    approvalCatalog: trustedCatalogSnapshotCodec.encode(catalog),
    approvalCatalogHash: hash(trustedCatalogSnapshotCodec.encode(catalog)),
    frozenAt: '2026-07-19T00:00:00.000Z',
  };
  return {
    buildPlan: verifiedBuildPlan(buildPlan),
    submissionContent: verifiedSubmissionContent(content),
    trustedCatalog: catalog,
    assets: [],
    verificationContext: dymod.options.verificationContext,
    manifestSigner: dymod.options.manifestSigner,
    signatureVerifier: dymod.options.signatureVerifier,
  };
}

function coverOnlyFixture() {
  const input = fixture();
  const source = {
    kind: 'draft_private' as const,
    environment: 'preview' as const,
    privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ab9',
    normalizerVersion: 'sharp-static-lossless-webp-v2' as const,
    blobId: `sha256:${coverSha256}` as const,
    sha256: coverSha256,
    mimeType: 'image/webp' as const,
    width: 64,
    height: 64,
    byteLength: 128,
  };
  const submissionContent = verifiedSubmissionContent({
    ...input.submissionContent.data,
    assets: {
      [coverAssetId]: {
        label: 'Package cover',
        path: WORKSHOP_COVER_ASSET_PATH,
        blobId: source.blobId,
        source,
      },
    },
  });
  const pathname = `packages/${dymodTestPackageRecordId}/releases/${
    input.submissionContent.data.package.version
  }/assets/${coverSha256}.webp`;
  const url = `${input.buildPlan.data.publicOrigin}/${pathname}`;
  return {
    ...input,
    buildPlan: verifiedBuildPlan({
      ...input.buildPlan.data,
      sourceLineage: {
        ...input.buildPlan.data.sourceLineage,
        contentHash: submissionContent.hash,
      },
    }),
    submissionContent,
    assets: [{
      assetId: coverAssetId,
      metadata: {
        normalizerVersion: source.normalizerVersion,
        blobId: source.blobId,
        sha256: source.sha256,
        mimeType: source.mimeType,
        width: source.width,
        height: source.height,
        byteLength: source.byteLength,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
      destination: {
        pathname,
        url,
        downloadUrl: `${url}?download=1`,
        etag: 'cover-etag',
        contentType: 'image/webp' as const,
        byteLength: source.byteLength,
      },
    }],
  };
}

describe('publication artifact builder', () => {
  it('deterministically compiles, signs, and hostile-reader verifies an artifact', async () => {
    const input = fixture();
    const first = await buildPublicationArtifact(input);
    const second = await buildPublicationArtifact(input);

    expect(first.artifactSha256).toBe(second.artifactSha256);
    expect(first.artifactBytes).toEqual(second.artifactBytes);
    expect(first.artifactByteLength).toBe(first.artifactBytes.byteLength);
    expect(first.manifestSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.manifest.signature.keyId).toBe(dymodTestSigningKeyId);
  });

  it('builds and hostile-reader verifies a package with only an explicit cover', async () => {
    const built = await buildPublicationArtifact(coverOnlyFixture());

    expect(built.manifest.payload.assets[coverAssetId]).toMatchObject({
      path: WORKSHOP_COVER_ASSET_PATH,
      blobId: `sha256:${coverSha256}`,
    });
  });

  it('uses verified raw plan, catalog, and content identities before stripping additions', async () => {
    const input = fixture();
    const contentEnvelope = {
      ...input.submissionContent.envelope,
      additiveRoot: 'future-content-root',
      data: {
        ...input.submissionContent.envelope.data,
        additiveData: { capability: 'future-content-reader' },
      },
    };
    const approvalCatalog = {
      ...input.buildPlan.data.approvalCatalog,
      additiveRoot: 'future-catalog-root',
      data: {
        ...input.buildPlan.data.approvalCatalog.data,
        additiveData: { capability: 'future-catalog-reader' },
      },
    };
    const buildPlanData = {
      ...input.buildPlan.data,
      sourceLineage: {
        ...input.buildPlan.data.sourceLineage,
        contentHash: hash(contentEnvelope),
      },
      approvalCatalogHash: hash(approvalCatalog),
    };
    const normalizedPlanEnvelope = publicationBuildPlanCodec.encode(buildPlanData);
    const buildPlanEnvelope = {
      ...normalizedPlanEnvelope,
      additiveRoot: 'future-plan-root',
      data: {
        ...normalizedPlanEnvelope.data,
        approvalCatalog,
        additiveData: { capability: 'future-plan-reader' },
      },
    };

    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: {
        data: buildPlanData,
        envelope: buildPlanEnvelope,
        hash: hash(buildPlanEnvelope),
      },
      submissionContent: {
        data: input.submissionContent.data,
        envelope: contentEnvelope,
        hash: hash(contentEnvelope),
        payloadBytes: payloadBytes(contentEnvelope),
      },
    })).resolves.toEqual(expect.objectContaining({
      artifactSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    }));
  });

  it('fails before build when frozen content identity drifts', async () => {
    const input = fixture();
    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: verifiedBuildPlan({
        ...input.buildPlan.data,
        sourceLineage: {
          ...input.buildPlan.data.sourceLineage,
          contentHash: 'f'.repeat(64),
        },
      }),
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('fails before build when the caller substitutes a catalog for the frozen approval', async () => {
    const input = fixture();
    const [manifest, ...remainingManifests] = input.trustedCatalog.cardManifests;
    expect(manifest).toBeDefined();
    const driftedCatalog = trustedCatalogSnapshotDataSchemaV2.parse({
      ...input.trustedCatalog,
      cardManifests: [{
        ...manifest!,
        cardManifestHash: `sha256:${'f'.repeat(64)}`,
      }, ...remainingManifests],
    });

    await expect(buildPublicationArtifact({
      ...input,
      trustedCatalog: driftedCatalog,
      verificationContext: {
        ...input.verificationContext,
        trustedCatalog: driftedCatalog,
      },
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('fails before build when the frozen approval catalog hash is poisoned', async () => {
    const input = fixture();
    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: verifiedBuildPlan({
        ...input.buildPlan.data,
        approvalCatalogHash: 'f'.repeat(64),
      }),
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });
});
