import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { describe, expect, it } from 'vitest';
import { canonicalJsonSha256 as publicationCanonicalHash } from '@daoyuan/schema/canonical-json-identity';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { WORKSHOP_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/assets';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  DYMOD_ARCHIVE_WRITER_PROFILE,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';

import {
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupBatchCodec,
  blobCleanupItemCodec,
  blobCleanupWorkflowRunCodec,
  packageReleaseAuthoringSnapshotCodec,
  packageReleaseCodec,
  packageReleasePrivateDataSchema,
  publicationAttemptCodec,
  publicationAttemptSupersededFailureV1,
  publicationBuildCodec,
  publicationBuildPlanCodec,
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  packageReleaseEnvelopeSchemaV2,
  PUBLICATION_BUILD_PROFILE_V2,
  PUBLICATION_BUILD_PROFILE_V3,
  publicationExecutionLeaseCodec,
  publicationFailureCodec,
  publicationObjectLedgerSchema,
  publicationObjectUrl,
  releaseArtifactPathname,
  releaseAssetPathname,
  type FrozenPublicationPlanV1,
  type PackageReleasePrivateData,
  type PublicationAttemptDataV1,
  type PublicationObjectLedger,
} from './index';

const ids = Object.freeze({
  releasePublication: '01890d57-02d8-7cc1-98a1-123456789a01',
  approval: '01890d57-02d8-7cc1-98a1-123456789a02',
  submission: '01890d57-02d8-7cc1-98a1-123456789a03',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a04',
  workItem: '01890d57-02d8-7cc1-98a1-123456789a05',
  snapshot: '01890d57-02d8-7cc1-98a1-123456789a06',
  validationRun: '01890d57-02d8-7cc1-98a1-123456789a07',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a08',
  actor: '01890d57-02d8-7cc1-98a1-123456789a09',
  object: '01890d57-02d8-7cc1-98a1-123456789a0a',
  artifactObject: '01890d57-02d8-7cc1-98a1-123456789a0b',
  build: '01890d57-02d8-7cc1-98a1-123456789a0c',
  release: '01890d57-02d8-7cc1-98a1-123456789a0d',
  cleanupBatch: '01890d57-02d8-7cc1-98a1-123456789a0e',
  cleanupItem: '01890d57-02d8-7cc1-98a1-123456789a0f',
  targetPackageRecord: '01890d57-02d8-7cc1-98a1-123456789a10',
});

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const packageName = `${publisherId}.snow`;
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a11';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a12';
const version = '1.0.0';
const origin = 'https://workshop-assets.example';
const assetSha = '1'.repeat(64);
const assetBlobId = `sha256:${assetSha}`;
const hashes = Object.freeze({
  snapshot: '2'.repeat(64),
  ruleset: '3'.repeat(64),
  report: '4'.repeat(64),
  content: '5'.repeat(64),
  catalog: '6'.repeat(64),
  plan: '7'.repeat(64),
  profile: '8'.repeat(64),
  inventory: '9'.repeat(64),
  manifest: 'a'.repeat(64),
  artifact: 'b'.repeat(64),
  entry: 'c'.repeat(64),
  authoring: 'd'.repeat(64),
});
const times = Object.freeze({
  created: '2026-07-19T00:00:00.000Z',
  started: '2026-07-19T00:01:00.000Z',
  renewed: '2026-07-19T00:02:00.000Z',
  expires: '2026-07-19T00:10:00.000Z',
  finished: '2026-07-19T00:11:00.000Z',
  published: '2026-07-19T00:12:00.000Z',
});

function providerDownloadUrl(url: string): string {
  return `${url}?download=1`;
}

type VersionedObjectEnvelope = Readonly<{
  schemaVersion: number;
  data: object;
}>;

function expectOrdinaryEnvelopeCompatibility(
  codec: Readonly<{
    decode(input: unknown): unknown;
    safeDecode(input: unknown): Readonly<{ success: boolean }>;
  }>,
  envelope: VersionedObjectEnvelope,
): void {
  expect(codec.decode({
    ...envelope,
    data: { ...envelope.data, addedDataField: 'ignored' },
    addedRootField: 'ignored',
  })).toEqual(envelope);
  expect(codec.safeDecode({
    ...envelope,
    schemaVersion: envelope.schemaVersion + 1,
  }).success).toBe(false);
}

const sourceLineage = Object.freeze({
  releasePublicationId: ids.releasePublication,
  approvalDecisionId: ids.approval,
  submissionId: ids.submission,
  packageRecordId: ids.packageRecord,
  workItemId: ids.workItem,
  snapshotId: ids.snapshot,
  snapshotHash: hashes.snapshot,
  validationRunId: ids.validationRun,
  rulesetVersion: 'workshop-ruleset-v1',
  reportHash: hashes.report,
  contentHash: hashes.content,
  packageId,
  version,
  baseReleaseId: null,
});

function configuredPlan(): FrozenPublicationPlanV1 {
  return {
    configuration: 'configured',
    plannedReleaseId: ids.release,
    sourceLineage,
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'workshop-preview-2026-01',
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: origin,
    approvalCatalog: {
      schemaVersion: 1,
      data: { cardManifests: [], packages: [] },
    },
    approvalCatalogHash: hashes.catalog,
    frozenAt: times.created,
  };
}

function lease() {
  return publicationExecutionLeaseCodec.encode({
    releasePublicationId: ids.releasePublication,
    attemptId: ids.attempt,
    generation: 1,
    workflowRunId: 'wrun_preview_01',
    acquiredAt: times.started,
    renewedAt: times.renewed,
    expiresAt: times.expires,
  });
}

function assetObject(status: 'planned' | 'written' | 'verified' = 'verified') {
  const pathname = releaseAssetPathname(ids.packageRecord, version, assetSha);
  const url = publicationObjectUrl(origin, pathname);
  const common = {
    objectId: ids.object,
    releasePublicationId: ids.releasePublication,
    ordinal: 0,
    buildPlanHash: hashes.plan,
    objectInventoryHash: hashes.inventory,
    owner: { packageRecordId: ids.packageRecord, packageId, version },
    environment: 'preview' as const,
    store: 'public' as const,
    storeIdentity: 'workshop-preview-blob-public' as const,
    publicOrigin: origin,
    pathname,
    object: {
      kind: 'asset' as const,
      assetId,
      normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
      blobId: assetBlobId,
      sha256: assetSha,
      mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
      width: 64,
      height: 64,
      byteLength: 128,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
    createdAt: times.created,
    updatedAt: status === 'planned' ? times.created : times.finished,
  };
  if (status === 'planned') {
    return {
      ...common,
      status,
      destination: null,
      writtenAt: null,
      verifiedAt: null,
    } satisfies PublicationObjectLedger;
  }
  const destination = {
    store: 'public' as const,
    url,
    downloadUrl: providerDownloadUrl(url),
    etag: 'etag-preview-asset-1',
    contentType: PUBLICATION_ASSET_CONTENT_TYPE,
  };
  if (status === 'written') {
    return {
      ...common,
      status,
      destination,
      writtenAt: times.started,
      verifiedAt: null,
    } satisfies PublicationObjectLedger;
  }
  return {
    ...common,
    status,
    destination,
    writtenAt: times.started,
    verifiedAt: times.finished,
  } satisfies PublicationObjectLedger;
}

function releaseFixture(): PackageReleasePrivateData {
  const assetPath = 'assets/snow.webp';
  const archivePath = `worldbooks/${entryId}.json`;
  const assetPathname = releaseAssetPathname(ids.packageRecord, version, assetSha);
  const assetUrl = publicationObjectUrl(origin, assetPathname);
  const artifactPathname = releaseArtifactPathname(ids.packageRecord, version);
  const packageIdentity = {
    type: 'mod' as const,
    id: packageId,
    name: packageName,
    version,
    displayName: 'Snow',
    publisherId,
  };
  const normalizedMetadata = {
    normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
    blobId: assetBlobId,
    sha256: assetSha,
    mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
    width: 64,
    height: 64,
    byteLength: 128,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  const content = submissionContentCodec.encode({
    contentVersion: dymodTestContentVersion,
    openingPresets: {},
    package: packageIdentity,
    summary: 'A snow package',
    tags: ['story'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow',
          worldbook: createDymodTestWorldbook(),
          images: [{ assetId, theme: 'default', tags: ['snow'], comment: 'Snow portrait' }],
        },
      },
    },
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
    readme: `![Snow](${assetPath})\n`,
    styles: {},
    assets: {
      [assetId]: {
        label: 'Snow',
        path: assetPath,
        blobId: assetBlobId,
        source: {
          kind: 'inherited_release',
          environment: 'preview',
          releaseId: ids.release,
          assetId,
          ...normalizedMetadata,
        },
      },
    },
  });
  const manifest = {
    schemaVersion: 3 as const,
    payload: {
      contentVersion: 2 as const,
      openingPresets: {},
      package: packageIdentity,
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'worldbook' as const,
          path: archivePath,
          defaultEnabled: true,
        },
      },
      ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
      files: [
        { path: 'README.md', sha256: 'e'.repeat(64), byteLength: 100 },
        { path: archivePath, sha256: hashes.entry, byteLength: 512 },
      ],
      assets: {
        [assetId]: { label: 'Snow', path: assetPath, blobId: assetBlobId },
      },
      blobs: [{
        blobId: assetBlobId,
        url: assetUrl,
        sha256: assetSha,
        mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
        width: 64,
        height: 64,
        byteLength: 128,
      }],
    },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: 'workshop-preview-2026-01',
      value: 'A'.repeat(86),
    },
  };
  const build = publicationBuildCodec.encode({
    buildId: ids.build,
    releasePublicationId: ids.releasePublication,
    buildPlan: publicationBuildPlanCodec.encode(configuredPlan()),
    buildPlanHash: hashes.plan,
    buildProfileHash: hashes.profile,
    objectInventoryHash: hashes.inventory,
    artifactObjectId: ids.artifactObject,
    assetObjectIds: [ids.object],
    signedManifest: {
      manifest,
      sha256: hashes.manifest,
      byteLength: 2_048,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-2026-01',
        trustDomain: 'preview',
      },
    },
    artifact: { sha256: hashes.artifact, byteLength: 4_096 },
    verification: 'hostile_reader_verified',
    builtAt: times.finished,
  });
  const authoringSnapshot = packageReleaseAuthoringSnapshotCodec.encode({
    releaseId: ids.release,
    packageRecordId: ids.packageRecord,
    packageId,
    version,
    sourceSubmissionId: ids.submission,
    sourceContentHash: hashes.content,
    environment: 'preview',
    content,
  });
  return {
    contentVersion: dymodTestContentVersion,
    releaseId: ids.release,
    releasePublicationId: ids.releasePublication,
    sourceLineage,
    environment: 'preview',
    build,
    authoringSnapshot,
    authoringSnapshotHash: hashes.authoring,
    relations: [{
      relationKind: 'dependency',
      targetKind: 'component',
      targetId: 'daoyuan.core',
      targetPackageRecordId: null,
      versionRange: '^5.2.0',
    }],
    entries: [{
      entryId,
      kind: 'worldbook',
      orderGroup: 'worldbook',
      ordinal: 0,
      archivePath,
      defaultEnabled: true,
      contentHash: hashes.entry,
      byteLength: 512,
    }],
    artifact: {
      access: 'private',
      objectId: ids.artifactObject,
      storeIdentity: 'workshop-preview-blob-private',
      pathname: artifactPathname,
      etag: 'etag-preview-artifact-1',
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      sha256: hashes.artifact,
      byteLength: 4_096,
    },
    assets: [{
      objectId: ids.object,
      publicStoreIdentity: 'workshop-preview-blob-public',
      pathname: assetPathname,
      url: assetUrl,
      downloadUrl: providerDownloadUrl(assetUrl),
      etag: 'etag-preview-asset-1',
      assetId,
      label: 'Snow',
      virtualPath: assetPath,
      contentType: PUBLICATION_ASSET_CONTENT_TYPE,
      ...normalizedMetadata,
    }],
    publishedAt: times.published,
  };
}

describe('publication build plan v1', () => {
  it('fails closed for M10 lineage-only rows after the rebaseline', () => {
    const legacyLineage: Record<string, unknown> = { ...sourceLineage };
    delete legacyLineage.baseReleaseId;
    const legacy = {
      schemaVersion: 1,
      data: { ...legacyLineage, addedDataField: 'ignored' },
      addedRootField: 'ignored',
    };
    expect(publicationBuildPlanCodec.safeDecode(legacy).success).toBe(false);
  });

  it('roundtrips only complete v1 plans and rejects environment drift', () => {
    const plan = configuredPlan();
    const envelope = publicationBuildPlanCodec.encode(plan);
    expect(publicationBuildPlanCodec.decode(envelope).data)
      .toEqual(plan);
    expectOrdinaryEnvelopeCompatibility(publicationBuildPlanCodec, envelope);
    expect(publicationBuildPlanCodec.safeDecode({
      schemaVersion: 1,
      data: { ...plan, trustDomain: 'production' },
    }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({
      schemaVersion: 1,
      data: {
        ...plan,
        approvalCatalog: { ...plan.approvalCatalog, schemaVersion: 2 },
      },
    }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({ schemaVersion: 4, data: plan }).success)
      .toBe(false);
  });
});

describe('publication attempt generation fence', () => {
  it('keeps pending attempts unclaimed and accepts generation 1 on a manual retry', () => {
    const pending: PublicationAttemptDataV1 = {
      attemptId: ids.attempt,
      releasePublicationId: ids.releasePublication,
      reason: 'initial',
      initiatedByProfileId: ids.actor,
      createdAt: times.created,
      status: 'pending',
      generation: null,
      workflowRunId: null,
      lease: null,
      startedAt: null,
      finishedAt: null,
      failure: null,
    };
    const envelope = publicationAttemptCodec.encode(pending);
    expect(publicationAttemptCodec.decode(envelope).data)
      .toEqual(pending);
    expectOrdinaryEnvelopeCompatibility(publicationAttemptCodec, envelope);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...pending,
        workflowRunId: 'wrun_registered_before_claim',
      },
    }).success).toBe(true);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...pending,
        workflowRunId: 'wrun_registered_before_claim',
        generation: 1,
      },
    }).success).toBe(false);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...pending,
        reason: 'manual_retry',
        status: 'running',
        generation: 1,
        workflowRunId: 'wrun_preview_01',
        lease: lease(),
        startedAt: times.started,
      },
    }).success).toBe(true);
  });

  it('rejects partial failed claims and strips legacy lease-token fields', () => {
    const failed = {
      attemptId: ids.attempt,
      releasePublicationId: ids.releasePublication,
      reason: 'manual_retry',
      initiatedByProfileId: ids.actor,
      createdAt: times.created,
      status: 'failed',
      generation: 1,
      workflowRunId: null,
      lease: null,
      startedAt: null,
      finishedAt: times.finished,
      failure: {
        schemaVersion: 1,
        data: {
          code: 'WORKFLOW_START_FAILED',
          classification: 'workflow_start',
          retryable: true,
          safeMessage: 'Workflow did not start',
        },
      },
    };
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: failed,
    }).success).toBe(false);
    expect(publicationExecutionLeaseCodec.currentSchema.parse({
      ...lease(),
      data: { ...lease().data, tokenHash: hashes.plan },
    })).toEqual(lease());
    expectOrdinaryEnvelopeCompatibility(publicationExecutionLeaseCodec, lease());
    expectOrdinaryEnvelopeCompatibility(publicationFailureCodec, failed.failure);
  });

  it('preserves registered pre-claim failures without granting a generation', () => {
    const superseded = {
      attemptId: ids.attempt,
      releasePublicationId: ids.releasePublication,
      reason: 'initial',
      initiatedByProfileId: ids.actor,
      createdAt: times.created,
      status: 'failed',
      generation: null,
      workflowRunId: 'wrun_registered_before_claim',
      lease: null,
      startedAt: null,
      finishedAt: times.finished,
      failure: {
        schemaVersion: 1,
        data: publicationAttemptSupersededFailureV1,
      },
    };
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: superseded,
    }).success).toBe(true);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...superseded,
        failure: {
          schemaVersion: 1,
          data: {
            code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
            classification: 'infrastructure',
            retryable: true,
            safeMessage: 'Publication infrastructure is temporarily unavailable',
          },
        },
      },
    }).success).toBe(true);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...superseded,
        failure: {
          schemaVersion: 1,
          data: {
            ...publicationAttemptSupersededFailureV1,
            code: 'PUBLICATION_OBJECT_WRITE_FAILED',
            classification: 'object_write',
          },
        },
      },
    }).success).toBe(false);
  });

  it('allows the control plane to supersede an unregistered pending attempt', () => {
    const superseded = {
      attemptId: ids.attempt,
      releasePublicationId: ids.releasePublication,
      reason: 'initial',
      initiatedByProfileId: ids.actor,
      createdAt: times.created,
      status: 'failed',
      generation: null,
      workflowRunId: null,
      lease: null,
      startedAt: null,
      finishedAt: times.finished,
      failure: {
        schemaVersion: 1,
        data: publicationAttemptSupersededFailureV1,
      },
    };
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: superseded,
    }).success).toBe(true);
    expect(publicationAttemptCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...superseded,
        failure: {
          schemaVersion: 1,
          data: {
            ...publicationAttemptSupersededFailureV1,
            safeMessage: 'A different control-plane failure',
          },
        },
      },
    }).success).toBe(false);
  });
});

describe('publication object ledger', () => {
  it('accepts complete identities and rejects an artifact without content identity', () => {
    expect(publicationObjectLedgerSchema.safeParse(assetObject()).success).toBe(true);
    const artifactPathname = releaseArtifactPathname(ids.packageRecord, version);
    expect(publicationObjectLedgerSchema.safeParse({
      ...assetObject('planned'),
      objectId: ids.artifactObject,
      ordinal: 1,
      store: 'private',
      storeIdentity: 'workshop-preview-blob-private',
      pathname: artifactPathname,
      object: { kind: 'artifact', sha256: null, byteLength: null },
    }).success).toBe(false);
    expect(publicationObjectLedgerSchema.safeParse({
      ...assetObject('planned'),
      objectId: ids.artifactObject,
      ordinal: 1,
      pathname: artifactPathname,
      object: { kind: 'artifact', sha256: hashes.artifact, byteLength: 4_096 },
    }).success).toBe(false);
  });

  it('accepts a private provider URL that namespaces the artifact below its bucket', () => {
    const pathname = releaseArtifactPathname(ids.packageRecord, version);
    const artifact = {
      ...assetObject(),
      objectId: ids.artifactObject,
      ordinal: 1,
      store: 'private',
      storeIdentity: 'workshop-preview-blob-private',
      pathname,
      object: {
        kind: 'artifact',
        sha256: hashes.artifact,
        byteLength: 4_096,
      },
      destination: {
        store: 'private',
        url: `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${pathname}`,
        etag: 'etag-preview-artifact-1',
        contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      },
    };

    expect(publicationObjectLedgerSchema.safeParse(artifact).success).toBe(true);
    expect(publicationObjectLedgerSchema.safeParse({
      ...artifact,
      destination: {
        ...artifact.destination,
        url: `${artifact.destination.url}.conflict`,
      },
    }).success).toBe(false);
  });

  it('rejects wrong download URLs, MIME types, and incomplete written artifacts', () => {
    const verified = assetObject();
    expect(publicationObjectLedgerSchema.safeParse({
      ...verified,
      destination: {
        ...verified.destination,
        downloadUrl: 'https://workshop-assets.example/packages/other?download=1',
      },
    }).success).toBe(false);
    expect(publicationObjectLedgerSchema.safeParse({
      ...verified,
      destination: { ...verified.destination, contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
    }).success).toBe(false);
    expect(publicationObjectLedgerSchema.safeParse({
      ...assetObject('written'),
      objectId: ids.artifactObject,
      ordinal: 1,
      store: 'private',
      storeIdentity: 'workshop-preview-blob-private',
      pathname: releaseArtifactPathname(ids.packageRecord, version),
      object: { kind: 'artifact', sha256: null, byteLength: null },
    }).success).toBe(false);
  });

  it('does not accept a historical envelope wrapper', () => {
    expect(publicationObjectLedgerSchema.safeParse({
      schemaVersion: 2,
      data: assetObject(),
    }).success).toBe(false);
  });
});

describe('publication cleanup handoff', () => {
  const activeRun = {
    cleanupBatchId: ids.cleanupBatch,
    sourceReleasePublicationId: ids.releasePublication,
    workflowRunId: 'wrun_preview_01',
    status: 'active' as const,
    registeredAt: times.created,
    terminalAt: null,
  };

  it('waits for every copied Workflow run to become terminal', () => {
    const waiting = {
      cleanupBatchId: ids.cleanupBatch,
      sourcePackageRecordId: ids.packageRecord,
      sourceReleasePublicationIds: [ids.releasePublication],
      environment: 'preview' as const,
      publicStoreIdentity: 'workshop-preview-blob-public' as const,
      workflowRuns: [activeRun],
      itemCount: 1,
      deletedItemCount: 0,
      createdAt: times.created,
      updatedAt: times.created,
      status: 'waiting_for_workflows' as const,
      startedAt: null,
      finishedAt: null,
      failure: null,
    };
    expect(blobCleanupBatchCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: waiting,
    }).success).toBe(true);
    expectOrdinaryEnvelopeCompatibility(
      blobCleanupWorkflowRunCodec,
      blobCleanupWorkflowRunCodec.encode(activeRun),
    );
    expectOrdinaryEnvelopeCompatibility(
      blobCleanupBatchCodec,
      blobCleanupBatchCodec.encode(waiting),
    );
    expect(blobCleanupBatchCodec.safeDecode({
      schemaVersion: 2,
      data: waiting,
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.safeDecode({
      schemaVersion: 1,
      data: { ...waiting, itemCount: 102 },
    }).success).toBe(true);
    expect(blobCleanupBatchCodec.encode({ ...waiting, itemCount: 102 })).toEqual({
      schemaVersion: 1,
      data: { ...waiting, itemCount: 102 },
    });
    expect(blobCleanupBatchCodec.safeDecode({
      schemaVersion: 3,
      data: waiting,
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: { ...waiting, status: 'pending' },
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...waiting,
        status: 'pending',
        workflowRuns: [{ ...activeRun, status: 'terminal', terminalAt: times.finished }],
        updatedAt: times.finished,
      },
    }).success).toBe(true);
  });

  it('requires a complete ETag-bearing identity before conditional deletion', () => {
    const ledger = assetObject('planned');
    const item = {
      cleanupItemId: ids.cleanupItem,
      cleanupBatchId: ids.cleanupBatch,
      sourceReleasePublicationId: ids.releasePublication,
      sourceObjectId: ids.object,
      ordinal: ledger.ordinal,
      buildPlanHash: ledger.buildPlanHash,
      objectInventoryHash: ledger.objectInventoryHash,
      environment: ledger.environment,
      store: ledger.store,
      storeIdentity: ledger.storeIdentity,
      publicOrigin: ledger.publicOrigin,
      owner: ledger.owner,
      pathname: ledger.pathname,
      object: ledger.object,
      destination: null,
      attemptCount: 0,
      createdAt: times.created,
      updatedAt: times.created,
      status: 'deleting' as const,
      nextAttemptAt: null,
      deletedAt: null,
      failure: null,
    };
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: item,
    }).success).toBe(false);
    const pendingItem = { ...item, status: 'pending' as const };
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: pendingItem,
    }).success).toBe(true);
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...pendingItem,
        sourceObjectId: ids.artifactObject,
        ordinal: 1,
        pathname: releaseArtifactPathname(ids.packageRecord, version),
        object: { kind: 'artifact', sha256: hashes.artifact, byteLength: 4_096 },
      },
    }).success).toBe(false);
    expect(blobCleanupItemCodec.safeDecode({
      schemaVersion: 2,
      data: pendingItem,
    }).success).toBe(false);
    expectOrdinaryEnvelopeCompatibility(
      blobCleanupItemCodec,
      blobCleanupItemCodec.encode(pendingItem),
    );

    const verified = assetObject('verified');
    if (verified.destination === null) throw new Error('Verified fixture must have a destination');
    const actualProviderUrl = verified.destination.url.replace(
      origin,
      'https://actual-workshop-store.example',
    );
    const recovered = {
      ...item,
      status: 'pending' as const,
      destination: {
        store: 'public' as const,
        url: actualProviderUrl,
        downloadUrl: providerDownloadUrl(actualProviderUrl),
        etag: verified.destination.etag,
        contentType: verified.destination.contentType,
      },
    };
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: recovered,
    }).success).toBe(true);
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: {
        ...recovered,
        destination: {
          ...recovered.destination,
          url: `${actualProviderUrl}-wrong-path`,
          downloadUrl: providerDownloadUrl(`${actualProviderUrl}-wrong-path`),
        },
      },
    }).success).toBe(false);
  });

  it('reads image cleanup items without the ledger blur placeholder', () => {
    const ledger = assetObject('planned');
    if (ledger.object.kind !== 'asset') throw new Error('Expected an asset ledger fixture');
    const { blurDataURL, ...cleanupObject } = ledger.object;
    expect(blurDataURL).toMatch(/^data:image\/webp;base64,/u);
    const item = {
      cleanupItemId: ids.cleanupItem,
      cleanupBatchId: ids.cleanupBatch,
      sourceReleasePublicationId: ids.releasePublication,
      sourceObjectId: ids.object,
      ordinal: ledger.ordinal,
      buildPlanHash: ledger.buildPlanHash,
      objectInventoryHash: ledger.objectInventoryHash,
      environment: ledger.environment,
      store: ledger.store,
      storeIdentity: ledger.storeIdentity,
      publicOrigin: ledger.publicOrigin,
      owner: ledger.owner,
      pathname: ledger.pathname,
      object: cleanupObject,
      destination: null,
      attemptCount: 0,
      createdAt: times.created,
      updatedAt: times.created,
      status: 'pending' as const,
      nextAttemptAt: null,
      deletedAt: null,
      failure: null,
    };
    const parses = (object: unknown) => blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: { ...item, object },
    }).success;

    expect(blobCleanupItemCodec.encode(item)).toEqual({ schemaVersion: 1, data: item });
    expect(parses(ledger.object)).toBe(true);
    expect(parses({ ...cleanupObject, blobId: `sha256:${'f'.repeat(64)}` })).toBe(false);
    expect(parses({ ...cleanupObject, mimeType: 'image/png' })).toBe(false);
    expect(parses({ ...cleanupObject, width: 0 })).toBe(false);
    expect(parses({ ...cleanupObject, assetId: null })).toBe(false);
    expect(parses({ ...cleanupObject, blurDataURL: 'not-a-data-url' })).toBe(false);
    expect(parses({ ...cleanupObject, unexpected: true })).toBe(false);
  });

  it('models Registry ReleaseDocument cleanup without publication build identities', () => {
    const pathname = `packages/${ids.packageRecord}/releases/${version}/release-document.json`;
    const releaseDocument = {
      cleanupItemId: ids.cleanupItem,
      cleanupBatchId: ids.cleanupBatch,
      sourceReleasePublicationId: ids.releasePublication,
      sourceObjectId: ids.object,
      ordinal: 101,
      buildPlanHash: null,
      objectInventoryHash: null,
      environment: 'preview' as const,
      store: 'public' as const,
      storeIdentity: 'workshop-preview-blob-public' as const,
      publicOrigin: origin,
      owner: {
        packageRecordId: ids.packageRecord,
        packageId,
        version,
      },
      pathname,
      object: {
        kind: 'registry_release_document' as const,
        sha256: hashes.manifest,
        byteLength: 128,
        mediaType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
      },
      destination: {
        store: 'public' as const,
        url: `${origin}/${pathname}`,
        downloadUrl: providerDownloadUrl(`${origin}/${pathname}`),
        etag: 'release-document-etag',
        contentType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
      },
      attemptCount: 0,
      createdAt: times.created,
      updatedAt: times.created,
      status: 'pending' as const,
      nextAttemptAt: null,
      deletedAt: null,
      failure: null,
    };

    expect(blobCleanupItemCodec.encode(releaseDocument)).toEqual({
      schemaVersion: 1,
      data: releaseDocument,
    });
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 1,
      data: { ...releaseDocument, buildPlanHash: hashes.plan },
    }).success).toBe(false);
    expect(blobCleanupItemCodec.safeDecode({
      schemaVersion: 4,
      data: releaseDocument,
    }).success).toBe(false);
  });
});

describe('PackageRelease closure', () => {
  it('roundtrips a release whose plan, manifest, projections, and objects close exactly', () => {
    const release = releaseFixture();
    const envelope = packageReleaseCodec.encode(release);
    expect(packageReleaseCodec.decode(envelope).data)
      .toEqual(release);
    expectOrdinaryEnvelopeCompatibility(packageReleaseCodec, envelope);
    expectOrdinaryEnvelopeCompatibility(
      packageReleaseAuthoringSnapshotCodec,
      release.authoringSnapshot,
    );
    expectOrdinaryEnvelopeCompatibility(publicationBuildCodec, release.build);
    expectOrdinaryEnvelopeCompatibility(
      publicationBuildPlanCodec,
      release.build.data.buildPlan,
    );
  });

  it('rejects manifest relation drift and duplicate blob identity', () => {
    const release = releaseFixture();
    expect(packageReleasePrivateDataSchema.safeParse(release).success).toBe(true);
    expect(packageReleasePrivateDataSchema.safeParse({
      ...release,
      relations: [],
    }).success).toBe(false);
    expect(packageReleasePrivateDataSchema.safeParse({
      ...release,
      assets: [...release.assets, release.assets[0]],
    }).success).toBe(false);
  });

  it('rejects authoring sources that do not rebind to the new release', () => {
    const release = releaseFixture();
    const snapshot = structuredClone(release.authoringSnapshot);
    const asset = snapshot.data.content.data.assets[assetId];
    if (asset?.source.kind !== 'inherited_release') throw new Error('Invalid test fixture');
    asset.source.releaseId = ids.targetPackageRecord;
    expect(packageReleasePrivateDataSchema.safeParse({
      ...release,
      authoringSnapshot: snapshot,
    }).success).toBe(false);
  });

  it('rejects current image metadata and private artifact drift', () => {
    const release = releaseFixture();
    const asset = release.assets[0];
    expect(asset).toBeDefined();

    expect(packageReleasePrivateDataSchema.safeParse({
      ...release,
      assets: [{ ...asset, blurDataURL: 'data:image/webp;base64,AAAB' }],
    }).success).toBe(false);
    expect(packageReleasePrivateDataSchema.safeParse({
      ...release,
      artifact: { ...release.artifact, sha256: 'f'.repeat(64) },
    }).success).toBe(false);
  });
});

describe('publication nested integrity boundaries', () => {
  it('keeps signed, identity, descriptor, and projection records strict', () => {
    const planEnvelope = publicationBuildPlanCodec.encode(configuredPlan());
    expect(publicationBuildPlanCodec.safeDecode({
      ...planEnvelope,
      data: {
        ...planEnvelope.data,
        sourceLineage: { ...planEnvelope.data.sourceLineage, addedLineageField: true },
      },
    }).success).toBe(false);

    const release = releaseFixture();
    expect(publicationBuildCodec.safeDecode({
      ...release.build,
      data: {
        ...release.build.data,
        signedManifest: {
          ...release.build.data.signedManifest,
          addedSignatureRecordField: true,
        },
      },
    }).success).toBe(false);

    expect(publicationObjectLedgerSchema.safeParse({
      ...assetObject(),
      object: { ...assetObject().object, addedDescriptorField: true },
    }).success).toBe(false);
    expect(publicationObjectLedgerSchema.safeParse({
      ...assetObject(),
      destination: {
        ...assetObject().destination,
        addedDestinationField: true,
      },
    }).success).toBe(false);

    const releaseEnvelope = packageReleaseCodec.encode(release);
    expect(packageReleaseCodec.safeDecode({
      ...releaseEnvelope,
      data: {
        ...releaseEnvelope.data,
        relations: [{ ...releaseEnvelope.data.relations[0], addedRelationField: true }],
      },
    }).success).toBe(false);
    expect(packageReleaseCodec.safeDecode({
      ...releaseEnvelope,
      data: {
        ...releaseEnvelope.data,
        entries: [{ ...releaseEnvelope.data.entries[0], addedEntryField: true }],
      },
    }).success).toBe(false);
    expect(packageReleaseCodec.safeDecode({
      ...releaseEnvelope,
      data: {
        ...releaseEnvelope.data,
        artifact: { ...releaseEnvelope.data.artifact, addedArtifactField: true },
      },
    }).success).toBe(false);
  });
});


describe('publication compiler profile lineage', () => {
  it('preserves historical selectors and rejects new nested versions under shipped envelopes', () => {
    const historical = publicationBuildPlanEnvelopeSchemaV1.parse({ schemaVersion: 1, data: configuredPlan() });
    expect(publicationBuildPlanCodec.decode(historical).data.buildProfile).toEqual(historical.data.buildProfile);
    const shippedProfile = publicationBuildPlanCodec.encode({ ...configuredPlan(), buildProfile: PUBLICATION_BUILD_PROFILE_V2 });
    expect(publicationBuildPlanEnvelopeSchemaV1.safeParse({ ...shippedProfile, schemaVersion: 1 }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({ ...shippedProfile, schemaVersion: 2 }).success).toBe(true);
    const current = publicationBuildPlanCodec.encode({
      ...configuredPlan(),
      buildProfile: PUBLICATION_BUILD_PROFILE_V3,
      approvalCatalog: { schemaVersion: 2, data: { cardManifests: [], packages: [] } },
    });
    expect(current.schemaVersion).toBe(3);
    expect(publicationBuildPlanCodec.safeDecode({ ...current, schemaVersion: 2 }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({
      ...current,
      schemaVersion: 2,
      data: { ...current.data, buildProfile: PUBLICATION_BUILD_PROFILE_V2 },
    }).success).toBe(false);
    const release = releaseFixture();
    expect(publicationBuildEnvelopeSchemaV2.safeParse({ ...release.build, schemaVersion: 2 }).success).toBe(false);
    expect(packageReleaseEnvelopeSchemaV2.safeParse({ schemaVersion: 2, data: release }).success).toBe(false);
    expect(packageReleaseCodec.decode(packageReleaseCodec.encode(release)).data.build).toEqual(release.build);
  });
});

describe('opening preset immutable publication closure', () => {
  it('binds inline preset content and order to the released authoring snapshot', () => {
    const release = releaseFixture();
    const manifest = release.build.data.signedManifest.manifest;
    const content = release.authoringSnapshot.data.content;
    if (manifest.schemaVersion !== 3 || content.schemaVersion !== 3) throw new Error('Expected current fixture');
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';
    const presets = { [presetId]: { displayName: '起步', scope: 'partial' as const, values: { protagonist: { identity: '山中人' } } } };
    manifest.payload.openingPresets = presets;
    manifest.payload.ordering.openingPresetOrder = [presetId];
    content.data.openingPresets = presets;
    content.data.ordering.openingPresetOrder = [presetId];
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 4, data: release }).success).toBe(true);
    manifest.payload.openingPresets = { [presetId]: { ...presets[presetId], displayName: '变更' } };
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 4, data: release }).success).toBe(false);
  });

  it('keeps signed V1 manifests unchanged while reading historical release envelopes', () => {
    const release = releaseFixture();
    const manifest = release.build.data.signedManifest.manifest;
    const source = release.authoringSnapshot.data.content;
    if (manifest.schemaVersion !== 3 || source.schemaVersion !== 3) throw new Error('Expected current fixture');
    const { contentVersion: ignoredTag, openingPresets: ignored, ordering, ...payload } = manifest.payload;
    const { openingPresetOrder: ignoredOrder, scriptOrder: ignoredScriptOrder, ...oldOrdering } = ordering;
    const { contentVersion: ignoredContentTag, openingPresets: ignoredContent, ordering: contentOrdering, ...sourceData } = source.data;
    const { openingPresetOrder: ignoredContentOrder, scriptOrder: ignoredContentScriptOrder, ...oldContentOrdering } = contentOrdering;
    const { contentVersion: ignoredReleaseTag, ...releaseData } = release;
    void ignoredTag; void ignored; void ignoredOrder; void ignoredScriptOrder; void ignoredContentTag; void ignoredContent; void ignoredContentOrder; void ignoredContentScriptOrder; void ignoredReleaseTag;
    const oldManifest = { ...manifest, schemaVersion: 1, payload: { ...payload, ordering: oldOrdering } };
    const oldRelease = { ...releaseData, build: { schemaVersion: 1, data: { ...release.build.data, buildPlan: { ...release.build.data.buildPlan, schemaVersion: 1 }, signedManifest: { ...release.build.data.signedManifest, manifest: oldManifest } } }, authoringSnapshot: { schemaVersion: 1, data: { ...release.authoringSnapshot.data, content: { schemaVersion: 1, data: { ...sourceData, ordering: oldContentOrdering } } } } };
    const normalized = packageReleaseCodec.decode({ schemaVersion: 1, data: oldRelease });
    expect(normalized.schemaVersion).toBe(4);
    expect(normalized.data.build.data.signedManifest.manifest).toEqual(oldManifest);
  });
});

// ---------------------------------------------------------------------------
// Frozen-byte conformance fixtures (docs/architecture/schema-evolution.md §7).
// Every string below is hand-authored from the release-revision (e69328810b)
// writer shapes for its envelope version and pinned as literal bytes; fixtures
// must never be regenerated from the live schema.
// ---------------------------------------------------------------------------

const frozenWorldbookJson = "{\"id\":7,\"keys\":[],\"secondary_keys\":[],\"comment\":\"\",\"content\":\"Snow falls over DaoYuan.\",\"constant\":false,\"selective\":false,\"insertion_order\":100,\"enabled\":true,\"position\":\"before_char\",\"use_regex\":true,\"extensions\":{\"position\":0,\"exclude_recursion\":false,\"display_index\":0,\"probability\":100,\"useProbability\":true,\"depth\":4,\"selectiveLogic\":0,\"outlet_name\":\"\",\"group\":\"\",\"group_override\":false,\"group_weight\":100,\"prevent_recursion\":false,\"delay_until_recursion\":false,\"scan_depth\":null,\"match_whole_words\":null,\"use_group_scoring\":false,\"case_sensitive\":null,\"automation_id\":\"\",\"role\":0,\"vectorized\":false,\"sticky\":null,\"cooldown\":null,\"delay\":null,\"match_persona_description\":false,\"match_character_description\":false,\"match_character_personality\":false,\"match_character_depth_prompt\":false,\"match_scenario\":false,\"match_creator_notes\":false,\"triggers\":[],\"ignore_budget\":false}}";
const frozenAssetPathname = `packages/${ids.packageRecord}/releases/${version}/assets/${assetSha}.webp`;
const frozenAssetUrl = `${origin}/${frozenAssetPathname}`;
const frozenArtifactPathname = `packages/${ids.packageRecord}/releases/${version}/artifact.dymod`;
const frozenWorldbookArchivePath = `worldbooks/${entryId}.json`;
const frozenPresetId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';

const frozenPackageIdentityJson = `{"type":"mod","id":"${packageId}","name":"${packageName}","version":"${version}","displayName":"Snow","publisherId":"${publisherId}"}`;

const frozenSourceLineageJson = `{"releasePublicationId":"${ids.releasePublication}","approvalDecisionId":"${ids.approval}","submissionId":"${ids.submission}","packageRecordId":"${ids.packageRecord}","workItemId":"${ids.workItem}","snapshotId":"${ids.snapshot}","snapshotHash":"${hashes.snapshot}","validationRunId":"${ids.validationRun}","rulesetVersion":"workshop-ruleset-v1","reportHash":"${hashes.report}","contentHash":"${hashes.content}","packageId":"${packageId}","version":"${version}","baseReleaseId":null}`;

const frozenContentEntryJson = `{"${entryId}":{"type":"worldbook","content":{"displayName":"Snow","worldbook":${frozenWorldbookJson},"images":[{"assetId":"${assetId}","theme":"default","tags":["snow"],"comment":"Snow portrait"}]}}}`;

const frozenContentAssetJson = `{"${assetId}":{"label":"Snow","path":"assets/snow.webp","blobId":"${assetBlobId}","source":{"kind":"inherited_release","environment":"preview","releaseId":"${ids.release}","assetId":"${assetId}","normalizerVersion":"static-lossless-webp-v3","blobId":"${assetBlobId}","sha256":"${assetSha}","mimeType":"image/webp","width":64,"height":64,"byteLength":128,"blurDataURL":"data:image/webp;base64,AAAA"}}}`;

const frozenOpeningPresetJson = `{"displayName":"起步","scope":"partial","values":{"protagonist":{"identity":"山中人"}}}`;

const frozenContentV1DataJson = `{"package":${frozenPackageIdentityJson},"summary":"A snow package","tags":["story"],"dependencies":{"daoyuan.core":"^5.2.0"},"conflicts":{},"entries":${frozenContentEntryJson},"ordering":{"worldbookOrder":["${entryId}"],"regexOrder":[],"styleOrder":[]},"readme":"![Snow](assets/snow.webp)","styles":{},"assets":${frozenContentAssetJson}}`;

const frozenContentV2DataJson = `{"package":${frozenPackageIdentityJson},"summary":"A snow package","tags":["story"],"dependencies":{"daoyuan.core":"^5.2.0"},"conflicts":{},"entries":${frozenContentEntryJson},"openingPresets":{"${frozenPresetId}":${frozenOpeningPresetJson}},"ordering":{"worldbookOrder":["${entryId}"],"regexOrder":[],"styleOrder":[],"openingPresetOrder":["${frozenPresetId}"]},"readme":"![Snow](assets/snow.webp)","styles":{},"assets":${frozenContentAssetJson}}`;

const frozenSnapshotV1 = `{"schemaVersion":1,"data":{"releaseId":"${ids.release}","packageRecordId":"${ids.packageRecord}","packageId":"${packageId}","version":"${version}","sourceSubmissionId":"${ids.submission}","sourceContentHash":"${hashes.content}","environment":"preview","content":{"schemaVersion":1,"data":${frozenContentV1DataJson}}}}`;

const frozenSnapshotV2 = `{"schemaVersion":2,"data":{"releaseId":"${ids.release}","packageRecordId":"${ids.packageRecord}","packageId":"${packageId}","version":"${version}","sourceSubmissionId":"${ids.submission}","sourceContentHash":"${hashes.content}","environment":"preview","content":{"schemaVersion":2,"data":${frozenContentV2DataJson}}}}`;

const frozenManifestFilesJson = `[{"path":"README.md","sha256":"${'e'.repeat(64)}","byteLength":100},{"path":"${frozenWorldbookArchivePath}","sha256":"${hashes.entry}","byteLength":512}]`;
const frozenManifestAssetsJson = `{"${assetId}":{"label":"Snow","path":"assets/snow.webp","blobId":"${assetBlobId}"}}`;
const frozenManifestBlobsJson = `[{"blobId":"${assetBlobId}","url":"${frozenAssetUrl}","sha256":"${assetSha}","mimeType":"image/webp","width":64,"height":64,"byteLength":128}]`;
const frozenManifestEntriesJson = `{"${entryId}":{"type":"worldbook","path":"${frozenWorldbookArchivePath}","defaultEnabled":true}}`;
const frozenManifestSignatureJson = `{"algorithm":"Ed25519","keyId":"workshop-preview-2026-01","value":"${'A'.repeat(86)}"}`;

const frozenManifestV1Json = `{"schemaVersion":1,"payload":{"package":${frozenPackageIdentityJson},"dependencies":{"daoyuan.core":"^5.2.0"},"conflicts":{},"entries":${frozenManifestEntriesJson},"ordering":{"worldbookOrder":["${entryId}"],"regexOrder":[],"styleOrder":[]},"files":${frozenManifestFilesJson},"assets":${frozenManifestAssetsJson},"blobs":${frozenManifestBlobsJson}},"signature":${frozenManifestSignatureJson}}`;

const frozenManifestV2Json = `{"schemaVersion":2,"payload":{"package":${frozenPackageIdentityJson},"dependencies":{"daoyuan.core":"^5.2.0"},"conflicts":{},"entries":${frozenManifestEntriesJson},"openingPresets":{"${frozenPresetId}":${frozenOpeningPresetJson}},"ordering":{"worldbookOrder":["${entryId}"],"regexOrder":[],"styleOrder":[],"openingPresetOrder":["${frozenPresetId}"]},"files":${frozenManifestFilesJson},"assets":${frozenManifestAssetsJson},"blobs":${frozenManifestBlobsJson}},"signature":${frozenManifestSignatureJson}}`;

const frozenArchiveProfileJson = JSON.stringify({
  schemaVersion: 1,
  container: 'zip',
  compression: 'store',
  compressionMethod: 0,
  entryOrder: 'manifest_first_then_payload_files_utf8_lexicographic',
  includeDirectoryEntries: false,
  timestamp: {
    year: 1980,
    monthIndex: 0,
    day: 1,
    hours: 0,
    minutes: 0,
    seconds: 0,
    milliseconds: 0,
    interpretation: 'local',
  },
  versionNeededToExtract: 10,
  versionMadeBy: 0x0314,
  unixMode: 0o100644,
  externalFileAttributes: 0o100644 * 0x10000,
  internalFileAttributes: 0,
  utf8Flag: true,
  zip64: false,
  dataDescriptor: false,
  encrypted: false,
  splitArchive: false,
  extraFields: 'forbidden',
  archiveComment: '',
  entryComment: '',
  prependedData: 'forbidden',
  appendedData: 'forbidden',
  limits: {
    maxArtifactBytes: 16 * 1024 * 1024,
    maxArchiveEntries: 512,
    maxManifestBytes: 2 * 1024 * 1024,
    maxEntryDocumentBytes: 1024 * 1024,
    maxReadmeBytes: 2 * 1024 * 1024,
    maxCssFileBytes: 512 * 1024,
    maxPayloadFileBytes: 8 * 1024 * 1024,
    maxTotalUncompressedBytes: 10 * 1024 * 1024,
    maxEntryPathBytes: 240,
  },
});

const frozenPlanBuildProfileV1Json = `{"contentCompiler":{"schemaVersion":1,"profile":"workshop-dymod-content-v1"},"archive":${frozenArchiveProfileJson}}`;
const frozenPlanBuildProfileV2Json = `{"contentCompiler":{"schemaVersion":2,"profile":"workshop-dymod-content-v2"},"archive":${frozenArchiveProfileJson}}`;
const frozenApprovalCatalogJson = `{"schemaVersion":1,"data":{"cardManifests":[],"packages":[]}}`;

const frozenPlanV1DataJson = `{"configuration":"configured","plannedReleaseId":"${ids.release}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","trustDomain":"preview","keyId":"workshop-preview-2026-01","buildProfile":${frozenPlanBuildProfileV1Json},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","approvalCatalog":${frozenApprovalCatalogJson},"approvalCatalogHash":"${hashes.catalog}","frozenAt":"${times.created}"}`;

const frozenPlanV2DataJson = `{"configuration":"configured","plannedReleaseId":"${ids.release}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","trustDomain":"preview","keyId":"workshop-preview-2026-01","buildProfile":${frozenPlanBuildProfileV2Json},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","approvalCatalog":${frozenApprovalCatalogJson},"approvalCatalogHash":"${hashes.catalog}","frozenAt":"${times.created}"}`;

const frozenPlanV1 = `{"schemaVersion":1,"data":${frozenPlanV1DataJson}}`;
const frozenPlanV2 = `{"schemaVersion":2,"data":${frozenPlanV2DataJson}}`;

const frozenSignedManifestV1Json = `{"manifest":${frozenManifestV1Json},"sha256":"${hashes.manifest}","byteLength":2048,"signature":{"algorithm":"Ed25519","keyId":"workshop-preview-2026-01","trustDomain":"preview"}}`;
const frozenSignedManifestV2Json = `{"manifest":${frozenManifestV2Json},"sha256":"${hashes.manifest}","byteLength":2048,"signature":{"algorithm":"Ed25519","keyId":"workshop-preview-2026-01","trustDomain":"preview"}}`;

const frozenBuildCommonJson = `"buildId":"${ids.build}","releasePublicationId":"${ids.releasePublication}","buildPlanHash":"${hashes.plan}","buildProfileHash":"${hashes.profile}","objectInventoryHash":"${hashes.inventory}","artifactObjectId":"${ids.artifactObject}","assetObjectIds":["${ids.object}"],"artifact":{"sha256":"${hashes.artifact}","byteLength":4096},"verification":"hostile_reader_verified","builtAt":"${times.finished}"`;

const frozenBuildV1 = `{"schemaVersion":1,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV1},"signedManifest":${frozenSignedManifestV1Json}}}`;
const frozenBuildV2 = `{"schemaVersion":2,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV1},"signedManifest":${frozenSignedManifestV2Json}}}`;
const frozenBuildV3 = `{"schemaVersion":3,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV2},"signedManifest":${frozenSignedManifestV2Json}}}`;

const frozenReleaseRelationsJson = `[{"relationKind":"dependency","targetKind":"component","targetId":"daoyuan.core","targetPackageRecordId":null,"versionRange":"^5.2.0"}]`;
const frozenReleaseEntriesJson = `[{"entryId":"${entryId}","kind":"worldbook","orderGroup":"worldbook","ordinal":0,"archivePath":"${frozenWorldbookArchivePath}","defaultEnabled":true,"contentHash":"${hashes.entry}","byteLength":512}]`;
const frozenReleaseArtifactJson = `{"access":"private","objectId":"${ids.artifactObject}","storeIdentity":"workshop-preview-blob-private","pathname":"${frozenArtifactPathname}","etag":"etag-preview-artifact-1","contentType":"application/octet-stream","sha256":"${hashes.artifact}","byteLength":4096}`;
const frozenReleaseAssetsJson = `[{"objectId":"${ids.object}","publicStoreIdentity":"workshop-preview-blob-public","pathname":"${frozenAssetPathname}","url":"${frozenAssetUrl}","downloadUrl":"${frozenAssetUrl}?download=1","etag":"etag-preview-asset-1","assetId":"${assetId}","label":"Snow","virtualPath":"assets/snow.webp","contentType":"image/webp","normalizerVersion":"static-lossless-webp-v3","blobId":"${assetBlobId}","sha256":"${assetSha}","mimeType":"image/webp","width":64,"height":64,"byteLength":128,"blurDataURL":"data:image/webp;base64,AAAA"}]`;

const frozenReleaseCommonJson = `"releaseId":"${ids.release}","releasePublicationId":"${ids.releasePublication}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","authoringSnapshotHash":"${hashes.authoring}","relations":${frozenReleaseRelationsJson},"entries":${frozenReleaseEntriesJson},"artifact":${frozenReleaseArtifactJson},"assets":${frozenReleaseAssetsJson},"publishedAt":"${times.published}"`;

const frozenReleaseV1 = `{"schemaVersion":1,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV1},"authoringSnapshot":${frozenSnapshotV1}}}`;
const frozenReleaseV2 = `{"schemaVersion":2,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV2},"authoringSnapshot":${frozenSnapshotV2}}}`;
const frozenReleaseV3 = `{"schemaVersion":3,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV3},"authoringSnapshot":${frozenSnapshotV2}}}`;

const frozenFailureV1 = `{"schemaVersion":1,"data":{"code":"PUBLICATION_INFRASTRUCTURE_FAILED","classification":"infrastructure","retryable":true,"safeMessage":"Publication infrastructure is temporarily unavailable"}}`;

const frozenLeaseDataJson = `{"releasePublicationId":"${ids.releasePublication}","attemptId":"${ids.attempt}","generation":1,"workflowRunId":"wrun_preview_01","acquiredAt":"${times.started}","renewedAt":"${times.renewed}","expiresAt":"${times.expires}"}`;
const frozenLeaseV1 = `{"schemaVersion":1,"data":${frozenLeaseDataJson}}`;

const frozenAttemptRunningV1 = `{"schemaVersion":1,"data":{"attemptId":"${ids.attempt}","releasePublicationId":"${ids.releasePublication}","reason":"initial","initiatedByProfileId":"${ids.actor}","createdAt":"${times.created}","status":"running","generation":1,"workflowRunId":"wrun_preview_01","lease":{"schemaVersion":1,"data":${frozenLeaseDataJson}},"startedAt":"${times.started}","finishedAt":null,"failure":null}}`;

const frozenCleanupRunV1 = `{"schemaVersion":1,"data":{"cleanupBatchId":"${ids.cleanupBatch}","sourceReleasePublicationId":"${ids.releasePublication}","workflowRunId":"wrun_preview_01","status":"active","registeredAt":"${times.created}","terminalAt":null}}`;

const frozenCleanupBatchV1 = `{"schemaVersion":1,"data":{"cleanupBatchId":"${ids.cleanupBatch}","sourcePackageRecordId":"${ids.packageRecord}","sourceReleasePublicationIds":["${ids.releasePublication}"],"environment":"preview","publicStoreIdentity":"workshop-preview-blob-public","workflowRuns":[{"cleanupBatchId":"${ids.cleanupBatch}","sourceReleasePublicationId":"${ids.releasePublication}","workflowRunId":"wrun_preview_01","status":"active","registeredAt":"${times.created}","terminalAt":null}],"itemCount":1,"deletedItemCount":0,"createdAt":"${times.created}","updatedAt":"${times.created}","status":"waiting_for_workflows","startedAt":null,"finishedAt":null,"failure":null}}`;

const frozenCleanupItemV1 = `{"schemaVersion":1,"data":{"cleanupItemId":"${ids.cleanupItem}","cleanupBatchId":"${ids.cleanupBatch}","sourceReleasePublicationId":"${ids.releasePublication}","sourceObjectId":"${ids.object}","ordinal":101,"buildPlanHash":null,"objectInventoryHash":null,"environment":"preview","store":"public","storeIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","owner":{"packageRecordId":"${ids.packageRecord}","packageId":"${packageId}","version":"${version}"},"pathname":"packages/${ids.packageRecord}/releases/${version}/release-document.json","object":{"kind":"registry_release_document","sha256":"${hashes.manifest}","byteLength":128,"mediaType":"application/json"},"destination":null,"attemptCount":0,"createdAt":"${times.created}","updatedAt":"${times.created}","status":"pending","nextAttemptAt":null,"deletedAt":null,"failure":null}}`;

describe('frozen publication failure bytes', () => {
  it('reads shipped v1 failure bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(publicationFailureCodec, frozenFailureV1);
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data.code).toBe('PUBLICATION_INFRASTRUCTURE_FAILED');
    expect(decoded.data.classification).toBe('infrastructure');
    expect(decoded.data.retryable).toBe(true);
  });
});

describe('frozen publication attempt bytes', () => {
  it('reads shipped v1 lease bytes and a running attempt with its embedded lease', () => {
    const lease = decodeFrozenBytes(publicationExecutionLeaseCodec, frozenLeaseV1);
    expect(lease.schemaVersion).toBe(1);
    expect(lease.data.generation).toBe(1);

    const attempt = decodeFrozenBytes(publicationAttemptCodec, frozenAttemptRunningV1);
    expect(attempt.schemaVersion).toBe(1);
    const running = attempt.data;
    if (running.status !== 'running' || running.lease === null) {
      throw new Error('Frozen attempt bytes must decode to a claimed running attempt');
    }
    expect(running.lease.data.attemptId).toBe(ids.attempt);
    expect(running.startedAt).toBe(running.lease.data.acquiredAt);
    expect(running.failure).toBeNull();
  });
});

describe('frozen publication cleanup bytes', () => {
  it('reads shipped v1 workflow run, batch, and item bytes', () => {
    const run = decodeFrozenBytes(blobCleanupWorkflowRunCodec, frozenCleanupRunV1);
    expect(run.schemaVersion).toBe(1);
    expect(run.data.status).toBe('active');

    const batch = decodeFrozenBytes(blobCleanupBatchCodec, frozenCleanupBatchV1);
    expect(batch.schemaVersion).toBe(1);
    expect(batch.data.status).toBe('waiting_for_workflows');
    expect(batch.data.workflowRuns[0]?.workflowRunId).toBe('wrun_preview_01');

    const item = decodeFrozenBytes(blobCleanupItemCodec, frozenCleanupItemV1);
    expect(item.schemaVersion).toBe(1);
    expect(item.data.object.kind).toBe('registry_release_document');
    expect(item.data.buildPlanHash).toBeNull();
  });
});

describe('frozen publication build plan bytes', () => {
  it('migrates shipped frozen v1 plan bytes to the v3 reader with the v1 compiler profile', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, frozenPlanV1);
    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.approvalCatalog.schemaVersion).toBe(1);
    expect(decoded.data.buildProfile.contentCompiler).toEqual({
      schemaVersion: 1,
      profile: 'workshop-dymod-content-v1',
    });
    expect(decoded.data.sourceLineage.baseReleaseId).toBeNull();
    expect(decoded.data.publicStoreIdentity).toBe('workshop-preview-blob-public');
  });

  it('reads frozen v2 plan bytes without reinterpreting their profile or catalog', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, frozenPlanV2);
    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.approvalCatalog.schemaVersion).toBe(1);
    expect(decoded.data.buildProfile.contentCompiler).toEqual({
      schemaVersion: 2,
      profile: 'workshop-dymod-content-v2',
    });
  });
});

describe('frozen archive profile limits in publication plans', () => {
  const shippedLimits = JSON.parse(frozenArchiveProfileJson).limits;

  it('keeps the exact shipped v1 limits when a v1 or v2 plan is read by the v3 reader', () => {
    for (const bytes of [frozenPlanV1, frozenPlanV2]) {
      const decoded = decodeFrozenBytes(publicationBuildPlanCodec, bytes);
      expect(decoded.data.buildProfile.archive).toEqual(JSON.parse(frozenArchiveProfileJson));
      expect(decoded.data.buildProfile.archive.schemaVersion).toBe(1);
      expect(decoded.data.buildProfile.archive.limits).toEqual(shippedLimits);
    }
    // The shipped constant is the frozen literal, not the current capacity.
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits).toEqual(shippedLimits);
  });

  it('freezes the archive writer profile in new v3 plans and reads both archive profiles', () => {
    const v3Plan = (archive: typeof PUBLICATION_BUILD_PROFILE_V3.archive) => publicationBuildPlanCodec.encode({
      ...configuredPlan(),
      buildProfile: { ...PUBLICATION_BUILD_PROFILE_V3, archive },
      approvalCatalog: { schemaVersion: 2, data: { cardManifests: [], packages: [] } },
    });
    // New approvals record exactly the limits the content compiler enforced.
    expect(PUBLICATION_BUILD_PROFILE_V3.archive).toEqual(DYMOD_ARCHIVE_WRITER_PROFILE);
    for (const archive of [DYMOD_ARCHIVE_BUILD_PROFILE_V1, DYMOD_ARCHIVE_BUILD_PROFILE_V2]) {
      const encoded = v3Plan(archive);
      expect(encoded.schemaVersion).toBe(3);
      expect(publicationBuildPlanCodec.decode(encoded).data.buildProfile.archive).toEqual(archive);
    }
    // A shipped plan envelope never admits the larger profile.
    const current = v3Plan(DYMOD_ARCHIVE_BUILD_PROFILE_V2);
    expect(publicationBuildPlanCodec.safeDecode({
      schemaVersion: 2,
      data: { ...current.data, buildProfile: { ...PUBLICATION_BUILD_PROFILE_V2, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V2 } },
    }).success).toBe(false);
    // The profile is part of the plan identity: the larger limits hash differently.
    expect(publicationCanonicalHash({ ...PUBLICATION_BUILD_PROFILE_V3, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V2 }))
      .not.toBe(publicationCanonicalHash({ ...PUBLICATION_BUILD_PROFILE_V3, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1 }));
  });

  it('rejects an archive profile that mixes versions and limits', () => {
    const plan = (archive: unknown) => publicationBuildPlanCodec.safeDecode({
      ...publicationBuildPlanCodec.encode({
        ...configuredPlan(),
        buildProfile: PUBLICATION_BUILD_PROFILE_V3,
        approvalCatalog: { schemaVersion: 2, data: { cardManifests: [], packages: [] } },
      }),
      data: {
        ...configuredPlan(),
        buildProfile: { ...PUBLICATION_BUILD_PROFILE_V3, archive },
        approvalCatalog: { schemaVersion: 2, data: { cardManifests: [], packages: [] } },
      },
    }).success;
    expect(plan(DYMOD_ARCHIVE_BUILD_PROFILE_V2)).toBe(true);
    expect(plan(DYMOD_ARCHIVE_BUILD_PROFILE_V1)).toBe(true);
    expect(plan({ ...DYMOD_ARCHIVE_BUILD_PROFILE_V1, schemaVersion: 2 })).toBe(false);
    expect(plan({ ...DYMOD_ARCHIVE_BUILD_PROFILE_V2, schemaVersion: 1 })).toBe(false);
    expect(plan({
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V2,
      limits: { ...DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits, maxEntryDocumentBytes: 1 },
    })).toBe(false);
  });
});

describe('frozen publication build bytes', () => {
  it('migrates shipped frozen v1 and v2 build bytes to the v4 reader and preserves the embedded plan', () => {
    const v1 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV1);
    expect(v1.schemaVersion).toBe(4);
    expect(v1.data.buildPlan.schemaVersion).toBe(1);
    expect(v1.data.signedManifest.manifest.schemaVersion).toBe(1);
    expect(v1.data.signedManifest.manifest.payload.package.id).toBe(packageId);

    const v2 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV2);
    expect(v2.schemaVersion).toBe(4);
    expect(v2.data.buildPlan.schemaVersion).toBe(1);
    expect(v2.data.signedManifest.manifest.schemaVersion).toBe(2);
    const v2Manifest = v2.data.signedManifest.manifest;
    if (v2Manifest.schemaVersion !== 2) throw new Error('Frozen v2 build bytes must carry a v2 manifest');
    expect(v2Manifest.payload.openingPresets[frozenPresetId])
      .toEqual({ displayName: '起步', scope: 'partial', values: { protagonist: { identity: '山中人' } } });
  });

  it('reads frozen v3 build bytes without reinterpreting them', () => {
    const v3 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV3);
    expect(v3.schemaVersion).toBe(4);
    expect(v3.data.buildPlan.schemaVersion).toBe(2);
    expect(v3.data.buildPlan.data.buildProfile.contentCompiler).toEqual({
      schemaVersion: 2,
      profile: 'workshop-dymod-content-v2',
    });
  });

  it('never admits a script-capable plan or manifest inside a shipped v3 build', () => {
    const currentPlan = frozenBuildV3.replace(
      `"buildPlan":${frozenPlanV2}`,
      `"buildPlan":${frozenPlanV2.replace('"schemaVersion":2,"data"', '"schemaVersion":3,"data"').replace('"schemaVersion":2,"profile":"workshop-dymod-content-v2"', '"schemaVersion":3,"profile":"workshop-dymod-content-v3"')}`,
    );
    expect(currentPlan).not.toBe(frozenBuildV3);
    expect(publicationBuildCodec.safeDecode(JSON.parse(currentPlan)).success).toBe(false);
    const currentManifest = frozenBuildV3.replace(
      '"schemaVersion":2,"payload":{',
      '"schemaVersion":3,"payload":{"contentVersion":2,',
    ).replace('"openingPresetOrder":["', '"scriptOrder":[],"openingPresetOrder":["');
    expect(publicationBuildCodec.safeDecode(JSON.parse(currentManifest)).success).toBe(false);
    expect(publicationBuildCodec.safeDecode(JSON.parse(currentManifest.replace('{"schemaVersion":3,"data"', '{"schemaVersion":4,"data"').replace(`"buildPlan":${frozenPlanV2}`, `"buildPlan":${frozenPlanV2.replace('"schemaVersion":2,"data"', '"schemaVersion":3,"data"')}`))).success).toBe(true);
  });
});

describe('frozen PackageRelease bytes', () => {
  it('migrates shipped frozen v1 release bytes to the v4 reader and preserves the v1 nested envelopes', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV1);
    expect(decoded.schemaVersion).toBe(4);
    expect(decoded.data.build.schemaVersion).toBe(1);
    expect(decoded.data.build.data.signedManifest.manifest.schemaVersion).toBe(1);
    expect(decoded.data.authoringSnapshot.schemaVersion).toBe(1);
    expect(decoded.data.authoringSnapshot.data.content.schemaVersion).toBe(1);
    // The v1 nested envelopes stay unmigrated inside the release aggregate.
    expect('openingPresets' in decoded.data.authoringSnapshot.data.content.data).toBe(false);
    expect(decoded.data.relations).toEqual([{
      relationKind: 'dependency',
      targetKind: 'component',
      targetId: 'daoyuan.core',
      targetPackageRecordId: null,
      versionRange: '^5.2.0',
    }]);
  });

  it('reads frozen v2 release bytes with the opening-preset lineage intact', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV2);
    expect(decoded.schemaVersion).toBe(4);
    expect(decoded.data.build.schemaVersion).toBe(2);
    expect(decoded.data.build.data.signedManifest.manifest.schemaVersion).toBe(2);
    const content = decoded.data.authoringSnapshot.data.content;
    if (content.schemaVersion !== 2) throw new Error('Frozen v2 release bytes must carry a v2 snapshot');
    expect(content.data.ordering.openingPresetOrder).toEqual([frozenPresetId]);
  });

  it('reads frozen v3 release bytes without reinterpreting them', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV3);
    expect(decoded.schemaVersion).toBe(4);
    expect(decoded.data.build.schemaVersion).toBe(3);
    expect(decoded.data.build.data.buildPlan.schemaVersion).toBe(2);
    const content = decoded.data.authoringSnapshot.data.content;
    if (content.schemaVersion !== 2) throw new Error('Frozen v3 release bytes must carry a v2 snapshot');
    expect(content.data.openingPresets[frozenPresetId])
      .toEqual({ displayName: '起步', scope: 'partial', values: { protagonist: { identity: '山中人' } } });
  });
});
