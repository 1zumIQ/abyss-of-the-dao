import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_WRITER_PROFILE,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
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
} from '@daoyuan/domain/resolution/contracts';
import {
  submissionContentCodec,
  submissionContentDataSchema,
  type SubmissionContentData,
} from '@daoyuan/domain/submission/content';
import {
  createStoredSubmissionContent,
  createTestEntryContentStore,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import {
  publicationBuildPlanCodec,
  publicationImagePathnameVersion,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import {
  releaseAssetPathname,
} from '@daoyuan/publication/domain/shared';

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

/** Regex/script resources of every fixture, read by the artifact builder. */
export const publicationArtifactTestEntryContent = createTestEntryContentStore();

function verifiedSubmissionContent(
  materialized: Parameters<typeof createStoredSubmissionContent>[0],
) {
  const data = createStoredSubmissionContent(materialized, publicationArtifactTestEntryContent).content;
  const envelope = submissionContentCodec.encode(data);
  return Object.freeze({
    data,
    envelope,
    hash: hashPublicationArtifactTestValue(envelope),
    payloadBytes: publicationArtifactTestPayloadBytes(envelope),
  });
}

/**
 * `current` freezes what new approvals freeze: compiler profile v4, which
 * publishes package-shared images. `profile-v3` is a publication approved
 * before it, which keeps publishing release-keyed images.
 */
export type PublicationArtifactTestProfile = 'current' | 'profile-v3';

export function createPublicationArtifactTestFixture(
  profile: PublicationArtifactTestProfile = 'current',
) {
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
        operation: 'add',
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
      contentHash: verifiedSubmissionContent(content).hash,
      packageId: dymod.packageIdentity.id,
      version: dymod.packageIdentity.version,
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: dymodTestSigningKeyId,
    buildProfile: {
      contentCompiler: profile === 'current'
        ? DYMOD_CONTENT_COMPILER_PROFILE_V4
        : DYMOD_CONTENT_COMPILER_PROFILE_V3,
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
    entryContent: publicationArtifactTestEntryContent.resolver,
    trustedCatalog: trustedCatalogSnapshotDataSchemaV2.parse(catalog),
    assets: [],
    verificationContext: dymod.options.verificationContext,
    manifestSigner: dymod.options.manifestSigner,
    signatureVerifier: dymod.options.signatureVerifier,
  };
}

export function createCoverOnlyPublicationArtifactTestFixture(
  profile: PublicationArtifactTestProfile = 'current',
) {
  const input = createPublicationArtifactTestFixture(profile);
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
        path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
        blobId: source.blobId,
        source,
      },
    },
  });
  // The layout the frozen profile publishes: package-shared under profile v4.
  const pathname = releaseAssetPathname(
    publicationImagePathnameVersion(input.buildPlan.data.buildProfile),
    dymodTestPackageRecordId,
    input.submissionContent.data.package.version,
    publicationArtifactTestCoverSha256,
  );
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

/** An image-free package with one script entry, which needs entry-content 2. */
export function createScriptPublicationArtifactTestFixture(
  profile: PublicationArtifactTestProfile = 'current',
) {
  const input = createPublicationArtifactTestFixture(profile);
  const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-00000000c001';
  const submissionContent = verifiedSubmissionContent({
    ...input.submissionContent.data,
    entries: {
      ...input.submissionContent.data.entries,
      [scriptEntryId]: {
        type: 'script',
        operation: 'add',
        content: {
          name: 'Inert script', enabled: false,
          content: 'export const ready = true;',
          info: '', button: { enabled: false, buttons: [] }, data: {},
          export_with: { data: false, button: false },
        },
      },
    },
    ordering: { ...input.submissionContent.data.ordering, scriptOrder: [scriptEntryId] },
  });
  return {
    ...input,
    buildPlan: verifiedPublicationArtifactTestBuildPlan({
      ...input.buildPlan.data,
      sourceLineage: { ...input.buildPlan.data.sourceLineage, contentHash: submissionContent.hash },
    }),
    submissionContent,
  };
}

/** Independent entry strings avoid underestimating the live large-source set. */
export function createLargePublicationArtifactTestFixture(shape: 'dense' | 'prose' | 'unsplittable' | 'script') {
  const input = createCoverOnlyPublicationArtifactTestFixture();
  const entries = Object.fromEntries(Array.from({ length: 6 }, (_, index) => {
    const entryId = `entry_01890d57-02d8-7cc1-98a1-${(0xb000 + index).toString(16).padStart(12, '0')}`;
    const text = shape === 'dense'
      ? '![x](assets/a.webp)\n'.repeat(16_500)
      : shape === 'prose'
        ? `Entry ${index}\n\n${'这是一行世界书内容。\n'.repeat(87_300)}`
        : `Entry ${index} ${'*动作* 这是一段没有换行的世界书内容。'.repeat(shape === 'script' ? 46_000 : 51_500)}`;
    return [entryId, {
      type: 'worldbook' as const,
      operation: 'add' as const,
      content: {
        displayName: `Entry ${index}`,
        worldbook: { ...createDymodTestWorldbook(), id: index, content: text },
        images: [],
      },
    }];
  }));
  const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-00000000b006';
  const scriptedEntries: SubmissionContentData['entries'] = shape !== 'script' ? {} : {
    [scriptEntryId]: {
      type: 'script' as const,
      operation: 'add' as const,
      content: {
        name: 'Large inert script', enabled: false,
        content: `/*${'large inert script fixture '.repeat(45_000)}*/`,
        info: '', button: { enabled: false, buttons: [] }, data: {},
        export_with: { data: false, button: false },
      },
    },
  };
  const submissionContent = verifiedSubmissionContent({
    ...input.submissionContent.data,
    package: shape === 'dense' ? input.submissionContent.data.package : {
      type: 'dlc', id: 'dlc:daoyuan.memory_fixture', name: 'daoyuan.memory_fixture',
      version: '1.0.0', displayName: 'Large publication memory fixture',
    },
    entries: { ...entries, ...scriptedEntries },
    ordering: { ...input.submissionContent.data.ordering, worldbookOrder: Object.keys(entries), scriptOrder: Object.keys(scriptedEntries) },
    assets: {
      [publicationArtifactTestCoverAssetId]: {
        ...input.submissionContent.data.assets[publicationArtifactTestCoverAssetId]!,
        // Dense references close this asset; other shapes retain a root cover.
        path: shape === 'dense' ? 'assets/a.webp' : WORKSHOP_DYMOD_COVER_ASSET_PATH,
      },
    },
  });
  return {
    ...input,
    verificationContext: { ...input.verificationContext, expectedPackage: submissionContent.data.package },
    buildPlan: verifiedPublicationArtifactTestBuildPlan({
      ...input.buildPlan.data,
      buildProfile: { ...input.buildPlan.data.buildProfile, archive: DYMOD_ARCHIVE_WRITER_PROFILE },
      sourceLineage: { ...input.buildPlan.data.sourceLineage, packageId: submissionContent.data.package.id, contentHash: submissionContent.hash },
    }),
    submissionContent,
  };
}
