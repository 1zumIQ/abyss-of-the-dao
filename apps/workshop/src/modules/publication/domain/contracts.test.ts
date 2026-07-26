import { describe, expect, it } from 'vitest';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@/modules/dymod/domain';
import { submissionContentCodec } from '@/modules/validation/domain';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupBatchCodec,
  blobCleanupItemCodec,
  blobCleanupWorkflowRunCodec,
  packageReleaseAuthoringSnapshotCodec,
  packageReleaseCodec,
  publicationAttemptCodec,
  publicationAttemptSupersededFailureV1,
  publicationBuildCodec,
  publicationBuildPlanCodec,
  publicationBuildPlanReadCodec,
  publicationExecutionLeaseCodec,
  publicationFailureCodec,
  publicationObjectLedgerCodec,
  publicationObjectUrl,
  releaseArtifactPathname,
  releaseAssetPathname,
  requireExecutablePublicationBuildPlan,
  type FrozenPublicationPlanV2,
  type PackageReleasePrivateDataV3,
  type PublicationAttemptDataV1,
  type PublicationObjectLedgerDataV2,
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
  rulesetManifestHash: hashes.ruleset,
  reportHash: hashes.report,
  contentHash: hashes.content,
  packageId,
  version,
  baseReleaseId: null,
});

function configuredPlan(): FrozenPublicationPlanV2 {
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
      normalizerVersion: 'sharp-static-webp-v1' as const,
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
    } satisfies PublicationObjectLedgerDataV2;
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
    } satisfies PublicationObjectLedgerDataV2;
  }
  return {
    ...common,
    status,
    destination,
    writtenAt: times.started,
    verifiedAt: times.finished,
  } satisfies PublicationObjectLedgerDataV2;
}

function worldbook() {
  return {
    id: 7,
    keys: [],
    secondary_keys: [],
    comment: '',
    content: 'Snow falls over DaoYuan.',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function releaseFixture(): PackageReleasePrivateDataV3 {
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
    normalizerVersion: 'sharp-static-webp-v1' as const,
    blobId: assetBlobId,
    sha256: assetSha,
    mimeType: PUBLICATION_ASSET_CONTENT_TYPE,
    width: 64,
    height: 64,
    byteLength: 128,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  const { blurDataURL, ...submissionSourceMetadata } = normalizedMetadata;
  void blurDataURL;
  const content = submissionContentCodec.encode({
    package: packageIdentity,
    summary: 'A snow package',
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: { [entryId]: { type: 'worldbook', content: worldbook() } },
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [] },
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
          ...submissionSourceMetadata,
        },
      },
    },
  });
  const manifest = {
    schemaVersion: 1 as const,
    payload: {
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
      ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [] },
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
    attemptId: ids.attempt,
    generation: 1,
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
      contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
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

describe('publication build plan V2', () => {
  it('migrates M10 lineage-only rows into a fail-closed read model', () => {
    const legacyLineage: Record<string, unknown> = { ...sourceLineage };
    delete legacyLineage.baseReleaseId;
    const migrated = publicationBuildPlanReadCodec.decode({
      schemaVersion: 1,
      data: { ...legacyLineage, addedDataField: 'ignored' },
      addedRootField: 'ignored',
    });
    expect(migrated.data.configuration).toBe('legacy_unconfigured');
    expect(migrated.data.sourceLineage).toEqual(legacyLineage);
    expect(() => requireExecutablePublicationBuildPlan(migrated.data)).toThrow(
      'not executable',
    );
    expect(publicationBuildPlanCodec.currentSchema.safeParse(migrated).success).toBe(false);
  });

  it('roundtrips only complete V2 plans and rejects environment drift', () => {
    const plan = configuredPlan();
    const envelope = publicationBuildPlanCodec.encode(plan);
    expect(publicationBuildPlanCodec.decode(envelope).data)
      .toEqual(plan);
    expectOrdinaryEnvelopeCompatibility(publicationBuildPlanCodec, envelope);
    expect(publicationBuildPlanCodec.safeDecode({
      schemaVersion: 2,
      data: { ...plan, trustDomain: 'production' },
    }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({ schemaVersion: 3, data: plan }).success)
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
  it('roundtrips complete verified identities and permits a planned artifact placeholder', () => {
    const envelope = publicationObjectLedgerCodec.encode(assetObject());
    expect(publicationObjectLedgerCodec.decode(envelope).data).toEqual(assetObject());
    expectOrdinaryEnvelopeCompatibility(publicationObjectLedgerCodec, envelope);
    const artifactPathname = releaseArtifactPathname(ids.packageRecord, version);
    expect(publicationObjectLedgerCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: {
        ...assetObject('planned'),
        objectId: ids.artifactObject,
        ordinal: 1,
        store: 'private',
        storeIdentity: 'workshop-preview-blob-private',
        pathname: artifactPathname,
        object: { kind: 'artifact', sha256: null, byteLength: null },
      },
    }).success).toBe(true);
  });

  it('rejects wrong download URLs, MIME types, and incomplete written artifacts', () => {
    const verified = assetObject();
    expect(publicationObjectLedgerCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: {
        ...verified,
        destination: {
          ...verified.destination,
          downloadUrl: 'https://workshop-assets.example/packages/other?download=1',
        },
      },
    }).success).toBe(false);
    expect(publicationObjectLedgerCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: {
        ...verified,
        destination: { ...verified.destination, contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE },
      },
    }).success).toBe(false);
    expect(publicationObjectLedgerCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: {
        ...assetObject('written'),
        objectId: ids.artifactObject,
        ordinal: 1,
        store: 'private',
        storeIdentity: 'workshop-preview-blob-private',
        pathname: releaseArtifactPathname(ids.packageRecord, version),
        object: { kind: 'artifact', sha256: null, byteLength: null },
      },
    }).success).toBe(false);
  });

  it('migrates historical public artifact identity without allowing a new public writer', () => {
    const pathname = releaseArtifactPathname(ids.packageRecord, version);
    const url = publicationObjectUrl(origin, pathname);
    const historical = {
      objectId: ids.artifactObject,
      releasePublicationId: ids.releasePublication,
      ordinal: 1,
      buildPlanHash: hashes.plan,
      objectInventoryHash: hashes.inventory,
      owner: { packageRecordId: ids.packageRecord, packageId, version },
      environment: 'preview' as const,
      publicStoreIdentity: 'workshop-preview-blob-public' as const,
      publicOrigin: origin,
      pathname,
      object: {
        kind: 'artifact' as const,
        sha256: hashes.artifact,
        byteLength: 4_096,
      },
      status: 'verified' as const,
      destination: {
        url,
        downloadUrl: providerDownloadUrl(url),
        etag: 'legacy-artifact-etag',
        contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
      },
      createdAt: times.created,
      updatedAt: times.finished,
      writtenAt: times.started,
      verifiedAt: times.finished,
    };

    const migrated = publicationObjectLedgerCodec.decode({
      schemaVersion: 1,
      data: historical,
    });
    expect(migrated).toMatchObject({
      schemaVersion: 2,
      data: {
        store: 'public',
        storeIdentity: 'workshop-preview-blob-public',
        destination: { store: 'public' },
      },
    });
    expect(publicationObjectLedgerCodec.currentSchema.safeParse(migrated).success)
      .toBe(false);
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
      schemaVersion: 2,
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
    expect(blobCleanupBatchCodec.decode({
      schemaVersion: 1,
      data: waiting,
    })).toEqual({ schemaVersion: 2, data: waiting });
    expect(blobCleanupBatchCodec.safeDecode({
      schemaVersion: 1,
      data: { ...waiting, itemCount: 102 },
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.encode({ ...waiting, itemCount: 102 })).toEqual({
      schemaVersion: 2,
      data: { ...waiting, itemCount: 102 },
    });
    expect(blobCleanupBatchCodec.safeDecode({
      schemaVersion: 3,
      data: waiting,
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: { ...waiting, status: 'pending' },
    }).success).toBe(false);
    expect(blobCleanupBatchCodec.currentSchema.safeParse({
      schemaVersion: 2,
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
      schemaVersion: 3,
      data: item,
    }).success).toBe(false);
    const pendingItem = { ...item, status: 'pending' as const };
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 3,
      data: pendingItem,
    }).success).toBe(true);
    const {
      store,
      storeIdentity,
      ...historicalPendingItem
    } = pendingItem;
    expect(store).toBe('public');
    expect(blobCleanupItemCodec.decode({
      schemaVersion: 2,
      data: {
        ...historicalPendingItem,
        publicStoreIdentity: storeIdentity,
      },
    })).toEqual({ schemaVersion: 3, data: pendingItem });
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
      schemaVersion: 3,
      data: recovered,
    }).success).toBe(true);
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 3,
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
      schemaVersion: 3,
      data: releaseDocument,
    });
    expect(blobCleanupItemCodec.currentSchema.safeParse({
      schemaVersion: 3,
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
    expect(packageReleaseCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: { ...release, relations: [] },
    }).success).toBe(false);
    expect(packageReleaseCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: { ...release, assets: [...release.assets, release.assets[0]] },
    }).success).toBe(false);
  });

  it('rejects authoring sources that do not rebind to the new release', () => {
    const release = releaseFixture();
    const snapshot = structuredClone(release.authoringSnapshot);
    const asset = snapshot.data.content.data.assets[assetId];
    if (asset?.source.kind !== 'inherited_release') throw new Error('Invalid test fixture');
    asset.source.releaseId = ids.targetPackageRecord;
    expect(packageReleaseCodec.currentSchema.safeParse({
      schemaVersion: 2,
      data: { ...release, authoringSnapshot: snapshot },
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

    const ledgerEnvelope = publicationObjectLedgerCodec.encode(assetObject());
    expect(publicationObjectLedgerCodec.safeDecode({
      ...ledgerEnvelope,
      data: {
        ...ledgerEnvelope.data,
        object: { ...ledgerEnvelope.data.object, addedDescriptorField: true },
      },
    }).success).toBe(false);
    expect(publicationObjectLedgerCodec.safeDecode({
      ...ledgerEnvelope,
      data: {
        ...ledgerEnvelope.data,
        destination: {
          ...ledgerEnvelope.data.destination,
          addedDestinationField: true,
        },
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
