import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { WORKSHOP_COVER_ASSET_PATH } from '@daoyuan/domain/assets';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  createDymodTestBuild,
  dymodTestEntryId,
  dymodTestPackageRecordId,
  dymodTestSigningKeyId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';
import {
  createDymodTestWorldbook,
  dymodTestContentVersion,
} from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
} from '@daoyuan/domain/resolution';
import {
  submissionContentCodec,
  submissionContentDataSchema,
} from '@daoyuan/domain/submission/content';

import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain';

export const publicationArtifactTestCoverAssetId =
  'asset_01890d57-02d8-7cc1-98a1-123456789ab8';
export const publicationArtifactTestCoverSha256 = '4'.repeat(64);

export const hashPublicationArtifactTestValue = (value: unknown) => createHash('sha256')
  .update(requireCanonicalJson(value), 'utf8')
  .digest('hex');

export const publicationArtifactTestPayloadBytes = (value: unknown) => Buffer.byteLength(
  requireCanonicalJson(value),
  'utf8',
);

export function verifiedPublicationArtifactTestBuildPlan(data: FrozenPublicationPlan) {
  const envelope = publicationBuildPlanCodec.encode(data);
  return Object.freeze({
    data,
    envelope,
    hash: hashPublicationArtifactTestValue(envelope),
  });
}

function verifiedSubmissionContent(
  data: ReturnType<typeof submissionContentDataSchema.parse>,
) {
  const envelope = submissionContentCodec.encode(data);
  return Object.freeze({
    data,
    envelope,
    hash: hashPublicationArtifactTestValue(envelope),
    payloadBytes: publicationArtifactTestPayloadBytes(envelope),
  });
}

export function createPublicationArtifactTestFixture() {
  const dymod = createDymodTestBuild();
  const content = submissionContentDataSchema.parse({
    contentVersion: dymodTestContentVersion,
    package: dymod.packageIdentity,
    summary: 'Snow package',
    tags: ['story'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    openingPresets: {},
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
      openingPresetOrder: [],
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  const catalog = dymod.options.verificationContext.trustedCatalog;
  const buildPlan: FrozenPublicationPlan = {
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
      reportHash: '3'.repeat(64),
      contentHash: hashPublicationArtifactTestValue(
        submissionContentCodec.encode(content),
      ),
      packageId: dymod.packageIdentity.id,
      version: dymod.packageIdentity.version,
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: dymodTestSigningKeyId,
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V3,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: dymod.options.verificationContext.publicBlobOrigin,
    approvalCatalog: trustedCatalogSnapshotCodec.encode(catalog),
    approvalCatalogHash: hashPublicationArtifactTestValue(
      trustedCatalogSnapshotCodec.encode(catalog),
    ),
    frozenAt: '2026-07-19T00:00:00.000Z',
  };
  return {
    buildPlan: verifiedPublicationArtifactTestBuildPlan(buildPlan),
    submissionContent: verifiedSubmissionContent(content),
    trustedCatalog: trustedCatalogSnapshotDataSchemaV2.parse(catalog),
    assets: [],
    verificationContext: dymod.options.verificationContext,
    manifestSigner: dymod.options.manifestSigner,
    signatureVerifier: dymod.options.signatureVerifier,
  };
}

export function createCoverOnlyPublicationArtifactTestFixture() {
  const input = createPublicationArtifactTestFixture();
  const source = {
    kind: 'draft_private' as const,
    environment: 'preview' as const,
    privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ab9',
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId: `sha256:${publicationArtifactTestCoverSha256}` as const,
    sha256: publicationArtifactTestCoverSha256,
    mimeType: 'image/webp' as const,
    width: 64,
    height: 64,
    byteLength: 128,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  const submissionContent = verifiedSubmissionContent({
    ...input.submissionContent.data,
    assets: {
      [publicationArtifactTestCoverAssetId]: {
        label: 'Package cover',
        path: WORKSHOP_COVER_ASSET_PATH,
        blobId: source.blobId,
        source,
      },
    },
  });
  const pathname = `packages/${dymodTestPackageRecordId}/releases/${
    input.submissionContent.data.package.version
  }/assets/${publicationArtifactTestCoverSha256}.webp`;
  return {
    ...input,
    buildPlan: verifiedPublicationArtifactTestBuildPlan({
      ...input.buildPlan.data,
      sourceLineage: {
        ...input.buildPlan.data.sourceLineage,
        contentHash: submissionContent.hash,
      },
    }),
    submissionContent,
    assets: [{
      assetId: publicationArtifactTestCoverAssetId,
      metadata: {
        normalizerVersion: source.normalizerVersion,
        blobId: source.blobId,
        sha256: source.sha256,
        mimeType: source.mimeType,
        width: source.width,
        height: source.height,
        byteLength: source.byteLength,
        blurDataURL: source.blurDataURL,
      },
      pathname,
    }],
  };
}
