import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { describe, expect, it } from 'vitest';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
  DYMOD_ARCHIVE_BUILD_PROFILE_V3,
  DYMOD_ARCHIVE_WRITER_PROFILE,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V2,
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';

import {
  blobCleanupItemDataSchemaV1,
  packageReleaseCodec,
  packageReleasePrivateDataSchema,
  publicationBuildCodec,
  publicationBuildEnvelopeSchemaV2,
  packageReleaseEnvelopeSchemaV2,
  publicationObjectLedgerSchema,
  type PackageReleasePrivateData,
  type PublicationObjectLedger,
} from './index';
import {
  publicationAttemptCodec,
  type PublicationAttemptDataV1,
} from './attempt';
import {
  publicationBuildPlanCodec,
  publicationBuildPlanEnvelopeSchemaV1,
  PUBLICATION_BUILD_PROFILE_V2,
  PUBLICATION_BUILD_PROFILE_V3,
  PUBLICATION_BUILD_PROFILE_V4,
  publicationBuildPlanWithoutCatalogWireSchema,
  publicationImagePathnameVersion,
  type FrozenPublicationPlan,
  type FrozenPublicationPlanV1,
} from './build-plan';
import {
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  publicationFailureCodec,
  isReleaseAssetPathname,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  releaseArtifactPathname,
  releaseAssetPathname,
} from './shared';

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

/** What new approvals freeze: compiler profile v4, whose images are package-shared. */
function currentPlan(): FrozenPublicationPlan {
  return {
    ...configuredPlan(),
    buildProfile: PUBLICATION_BUILD_PROFILE_V4,
    approvalCatalog: { schemaVersion: 2, data: { cardManifests: [], packages: [] } },
  };
}

/** A plan approved before profile v4 that is still published under its frozen profile. */
function profileV3Plan(): FrozenPublicationPlan {
  return { ...currentPlan(), buildProfile: PUBLICATION_BUILD_PROFILE_V3 };
}

function assetObject(
  status: 'planned' | 'written' | 'verified' = 'verified',
  pathnameVersion: 1 | 2 = 2,
) {
  const pathname = releaseAssetPathname(pathnameVersion, ids.packageRecord, version, assetSha);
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
      normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
      blobId: assetBlobId,
      sha256: assetSha,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
    contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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

/**
 * `current` is a new approval (profile v4, package-shared images, Manifest v4);
 * `profile-v3` a plan frozen under profile v3 and published since (release-keyed
 * images, Manifest v3); `profile-v1` the shipped Plan v1 shape.
 */
type ReleaseFixtureLayout = 'current' | 'profile-v3' | 'profile-v1';

function releaseFixture(layout: ReleaseFixtureLayout = 'current'): PackageReleasePrivateData {
  const plan = layout === 'current'
    ? currentPlan()
    : layout === 'profile-v3' ? profileV3Plan() : configuredPlan();
  const assetPath = 'assets/snow.webp';
  const archivePath = `worldbooks/${entryId}.json`;
  const assetPathname = releaseAssetPathname(
    publicationImagePathnameVersion(plan.buildProfile),
    ids.packageRecord,
    version,
    assetSha,
  );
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
    normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
    blobId: assetBlobId,
    sha256: assetSha,
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
        operation: 'add',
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
    schemaVersion: layout === 'current' ? 4 as const : 3 as const,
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
        mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
    buildPlan: publicationBuildPlanCodec.encode(plan),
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
      operation: 'add',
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
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      ...normalizedMetadata,
    }],
    publishedAt: times.published,
  };
}

/** The release artifact's ledger row in the private store, built on the asset row's lifecycle. */
function artifactObject(status: 'planned' | 'written' | 'verified' = 'planned') {
  return {
    ...assetObject(status),
    objectId: ids.artifactObject,
    ordinal: 1,
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    pathname: releaseArtifactPathname(ids.packageRecord, version),
    object: { kind: 'artifact', sha256: hashes.artifact, byteLength: 4_096 },
  };
}

/** A pending cleanup item frozen from the planned asset ledger row. */
function cleanupItem() {
  const ledger = assetObject('planned');
  return {
    cleanupItemId: ids.cleanupItem,
    cleanupBatchId: ids.cleanupBatch,
    sourceReleasePublicationId: ids.releasePublication,
    sourceObjectId: ledger.objectId,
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
    createdAt: times.created,
    updatedAt: times.created,
    status: 'pending' as const,
    deletedAt: null,
  };
}

const parsesLedger = (value: unknown) => publicationObjectLedgerSchema.safeParse(value).success;
const parsesCleanupItem = (value: unknown) => blobCleanupItemDataSchemaV1.safeParse(value).success;
const parsesRelease = (value: unknown) => packageReleasePrivateDataSchema.safeParse(value).success;

/** The release as v1-v6 recorded it: every entry an addition that states no operation. */
/** The release as v6 recorded it: additions only, under Build v5 and its embedded-catalog plan. */
function releaseWithoutOperations(release: PackageReleasePrivateData) {
  const { build } = release;
  return {
    ...release,
    build: {
      schemaVersion: 5,
      data: { ...build.data, buildPlan: { ...build.data.buildPlan, schemaVersion: 4 } },
    },
    entries: release.entries.map((entry) => {
      if (entry.operation !== 'add') throw new Error('Releases before v7 hold additions only');
      const { operation: _operation, ...addition } = entry;
      return addition;
    }),
  };
}

const replacementTarget = Object.freeze({ packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_mountain' });
const replacementPatch = Object.freeze([
  { op: 'replace', path: '/worldbook/content', value: 'Snow falls on the mountain.' },
] as const);

/**
 * The current release with its one worldbook entry replaced by a patch of a
 * built-in entry: a patch-only release at entry-content 4. The patch keeps
 * the README's image reference, so the asset inventory is unchanged.
 */
function patchOnlyReleaseFixture(): PackageReleasePrivateData {
  const release = structuredClone(releaseFixture('current'));
  const manifest = release.build.data.signedManifest.manifest;
  const content = release.authoringSnapshot.data.content;
  if (manifest.schemaVersion !== 4 || content.schemaVersion !== 4) throw new Error('Expected current fixture');
  const archivePath = `worldbooks/${entryId}.json`;
  Object.assign(manifest.payload, {
    contentVersion: 4,
    entries: { [entryId]: { type: 'worldbook', operation: 'replace', path: archivePath } },
    ordering: { ...manifest.payload.ordering, worldbookOrder: [] },
  });
  Object.assign(content.data, {
    entries: { [entryId]: { type: 'worldbook', operation: 'replace', target: replacementTarget, patch: replacementPatch } },
    ordering: { ...content.data.ordering, worldbookOrder: [] },
  });
  return {
    ...release,
    entries: [{
      entryId,
      kind: 'worldbook',
      operation: 'replace',
      target: { ...replacementTarget },
      archivePath,
      contentHash: hashes.entry,
      byteLength: 512,
    }],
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

  it('roundtrips a complete v1 plan', () => {
    const plan = configuredPlan();
    const envelope = publicationBuildPlanCodec.encode(plan);
    expect(publicationBuildPlanCodec.decode(envelope).data).toEqual(plan);
    expectOrdinaryEnvelopeCompatibility(publicationBuildPlanCodec, envelope);
  });

  it.each([
    ['a trust domain outside its environment', () => ({
      schemaVersion: 1, data: { ...configuredPlan(), trustDomain: 'production' },
    })],
    ['a v2 approval catalog', () => {
      const plan = configuredPlan();
      return { schemaVersion: 1, data: { ...plan, approvalCatalog: { ...plan.approvalCatalog, schemaVersion: 2 } } };
    }],
    ['an unknown envelope version', () => ({ schemaVersion: 6, data: configuredPlan() })],
  ])('rejects a v1 plan with %s', (_case, envelope) => {
    expect(publicationBuildPlanCodec.safeDecode(envelope()).success).toBe(false);
  });
});

describe('publication attempt identity', () => {
  it('round-trips a started attempt that cannot start before it is created', () => {
    const attempt: PublicationAttemptDataV1 = {
      attemptId: ids.attempt,
      releasePublicationId: ids.releasePublication,
      reason: 'manual_retry',
      initiatedByProfileId: ids.actor,
      createdAt: times.created,
      status: 'running',
      startedAt: times.started,
      finishedAt: null,
      failure: null,
    };
    expect(publicationAttemptCodec.decode(publicationAttemptCodec.encode(attempt)).data)
      .toEqual(attempt);
    expect(publicationAttemptCodec.safeDecode({
      schemaVersion: 1,
      data: { ...attempt, createdAt: times.renewed },
    }).success).toBe(false);
  });
});

describe('publication object ledger', () => {
  const privateProviderUrl = (pathname: string) => (
    `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${pathname}`
  );
  /** A verified artifact whose private provider URL namespaces it below its bucket. */
  function verifiedArtifact(url = privateProviderUrl(releaseArtifactPathname(ids.packageRecord, version))) {
    return {
      ...artifactObject('verified'),
      destination: {
        store: 'private',
        url,
        etag: 'etag-preview-artifact-1',
        contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      },
    };
  }

  it.each([
    ['a verified image', () => assetObject()],
    ['a planned artifact with its content identity', () => artifactObject()],
    ['a private provider URL that namespaces the artifact below its bucket', () => verifiedArtifact()],
  ])('accepts %s', (_case, ledger) => {
    expect(parsesLedger(ledger())).toBe(true);
  });

  it.each([
    ['a planned artifact without content identity', () => ({
      ...artifactObject(), object: { kind: 'artifact', sha256: null, byteLength: null },
    })],
    ['an image at another package\'s shared pathname', () => {
      const verified = assetObject();
      const otherPathname = releaseAssetPathname(2, ids.targetPackageRecord, version, verified.object.sha256);
      return {
        ...verified,
        pathname: otherPathname,
        destination: {
          ...verified.destination,
          url: publicationObjectUrl(origin, otherPathname),
          downloadUrl: providerDownloadUrl(publicationObjectUrl(origin, otherPathname)),
        },
      };
    }],
    ['an artifact in the public store', () => ({
      ...artifactObject(), store: 'public', storeIdentity: 'workshop-preview-blob-public',
    })],
    ['a written artifact without content identity', () => ({
      ...artifactObject('written'), object: { kind: 'artifact', sha256: null, byteLength: null },
    })],
    ['a private provider URL off the artifact pathname', () => verifiedArtifact(
      `${privateProviderUrl(releaseArtifactPathname(ids.packageRecord, version))}.conflict`,
    )],
    ['a download URL for another object', () => {
      const verified = assetObject();
      return {
        ...verified,
        destination: { ...verified.destination, downloadUrl: 'https://workshop-assets.example/packages/other?download=1' },
      };
    }],
    ['an artifact MIME type on an image', () => {
      const verified = assetObject();
      return { ...verified, destination: { ...verified.destination, contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } };
    }],
    ['a historical envelope wrapper', () => ({ schemaVersion: 2, data: assetObject() })],
  ])('rejects %s', (_case, ledger) => {
    expect(parsesLedger(ledger())).toBe(false);
  });
});

describe('publication cleanup handoff', () => {
  function verifiedAssetDestination() {
    const { destination } = assetObject('verified');
    if (destination === null) throw new Error('Verified fixture must have a destination');
    return destination;
  }
  /** A pending item whose object was found at the provider's actual URL during recovery. */
  function recoveredCleanupItem(url: string) {
    const { etag, contentType } = verifiedAssetDestination();
    return {
      ...cleanupItem(),
      destination: { store: 'public' as const, url, downloadUrl: providerDownloadUrl(url), etag, contentType },
    };
  }
  const actualProviderUrl = () => verifiedAssetDestination().url.replace(
    origin,
    'https://actual-workshop-store.example',
  );

  it.each([
    ['a planned item', () => cleanupItem()],
    ['a recovered item at the provider URL of its pathname', () => recoveredCleanupItem(actualProviderUrl())],
  ])('accepts %s', (_case, item) => {
    expect(parsesCleanupItem(item())).toBe(true);
  });

  it.each([
    ['an artifact object under the image pathname identity', () => ({
      ...cleanupItem(),
      sourceObjectId: ids.artifactObject,
      ordinal: 1,
      pathname: releaseArtifactPathname(ids.packageRecord, version),
      object: { kind: 'artifact', sha256: hashes.artifact, byteLength: 4_096 },
    })],
    ['a recovered provider URL off its pathname', () => recoveredCleanupItem(`${actualProviderUrl()}-wrong-path`)],
  ])('rejects a cleanup item whose frozen storage identity does not match its object: %s', (_case, item) => {
    expect(parsesCleanupItem(item())).toBe(false);
  });

  describe('image cleanup items without the ledger blur placeholder', () => {
    const ledgerImage = () => {
      const { object } = assetObject('planned');
      if (object.kind !== 'asset') throw new Error('Expected an asset ledger fixture');
      return object;
    };
    const cleanupImage = () => {
      const { blurDataURL, ...image } = ledgerImage();
      void blurDataURL;
      return image;
    };

    it('reads an image with or without the ledger blur placeholder', () => {
      const image = ledgerImage();
      expect(parsesCleanupItem({ ...cleanupItem(), object: image })).toBe(true);
      expect(parsesCleanupItem({ ...cleanupItem(), object: cleanupImage() })).toBe(true);
    });

    it.each([
      ['another blob ID', { blobId: `sha256:${'f'.repeat(64)}` }],
      ['a non-WebP MIME type', { mimeType: 'image/png' }],
      ['a zero width', { width: 0 }],
      ['no asset ID', { assetId: null }],
      ['a malformed blur placeholder', { blurDataURL: 'not-a-data-url' }],
      ['an unknown field', { unexpected: true }],
    ])('rejects an image with %s', (_case, change) => {
      expect(parsesCleanupItem({ ...cleanupItem(), object: { ...cleanupImage(), ...change } })).toBe(false);
    });
  });

  it('models Registry ReleaseDocument cleanup without publication build identities', () => {
    const pathname = `packages/${ids.packageRecord}/releases/${version}/release-document.json`;
    const releaseDocument = {
      ...cleanupItem(),
      ordinal: 101,
      buildPlanHash: null,
      objectInventoryHash: null,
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
    };

    expect(parsesCleanupItem(releaseDocument)).toBe(true);
    expect(parsesCleanupItem({ ...releaseDocument, buildPlanHash: hashes.plan })).toBe(false);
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

  it.each([
    ['manifest relation drift', (release: PackageReleasePrivateData) => ({ ...release, relations: [] })],
    ['a duplicate blob identity', (release: PackageReleasePrivateData) => ({
      ...release, assets: [...release.assets, release.assets[0]],
    })],
    ['an authoring source that does not rebind to the new release', (release: PackageReleasePrivateData) => {
      const snapshot = structuredClone(release.authoringSnapshot);
      const asset = snapshot.data.content.data.assets[assetId];
      if (asset?.source.kind !== 'inherited_release') throw new Error('Invalid test fixture');
      asset.source.releaseId = ids.targetPackageRecord;
      return { ...release, authoringSnapshot: snapshot };
    }],
  ])('rejects %s', (_case, change) => {
    expect(parsesRelease(change(releaseFixture()))).toBe(false);
  });

  it.each([
    ['current image metadata drift', ['assets', 0], (release: PackageReleasePrivateData) => ({
      ...release, assets: release.assets.map((asset) => ({ ...asset, blurDataURL: 'data:image/webp;base64,AAAB' })),
    })],
    ['private artifact drift', ['artifact'], (release: PackageReleasePrivateData) => ({
      ...release, artifact: { ...release.artifact, sha256: 'f'.repeat(64) },
    })],
  ])('rejects %s at its record', (_case, path, change) => {
    expect(packageReleasePrivateDataSchema.safeParse(change(releaseFixture())).error?.issues)
      .toEqual([expect.objectContaining({ code: 'custom', path })]);
  });
});

describe('PackageRelease v7 entry operations', () => {
  it('records a patch-only release whose replacement names its target and holds no switch or slot', () => {
    const release = patchOnlyReleaseFixture();
    expect(parsesRelease(release)).toBe(true);
    const envelope = packageReleaseCodec.encode(release);
    expect(envelope.schemaVersion).toBe(7);
    expect(packageReleaseCodec.decode(envelope).data).toEqual(release);
    expect(release.entries[0]).not.toHaveProperty('defaultEnabled');
    expect(release.entries[0]).not.toHaveProperty('ordinal');
  });

  it('keeps v6 a reader of additions only', () => {
    const release = releaseFixture();
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 6, data: releaseWithoutOperations(release) }).success).toBe(true);
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 6, data: release }).success).toBe(false);
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 6, data: patchOnlyReleaseFixture() }).success).toBe(false);
  });

  it.each([
    ['a replacement whose target drifted from the authored one', (release: PackageReleasePrivateData) => ({
      ...release,
      entries: release.entries.map((entry) => ({ ...entry, target: { ...replacementTarget, entryId: 'daoyuan.worldbook.other' } })),
    })],
    ['a replacement recorded as an addition', (release: PackageReleasePrivateData) => ({
      ...release,
      entries: release.entries.map(({ entryId: id, kind, archivePath, contentHash, byteLength }) => ({
        entryId: id, kind, operation: 'add', orderGroup: 'worldbook', ordinal: 0, archivePath, defaultEnabled: true, contentHash, byteLength,
      })),
    })],
    ['a replacement with an ordering slot', (release: PackageReleasePrivateData) => ({
      ...release,
      entries: release.entries.map((entry) => ({ ...entry, ordinal: 0 })),
    })],
    ['a replacement with a default switch', (release: PackageReleasePrivateData) => ({
      ...release,
      entries: release.entries.map((entry) => ({ ...entry, defaultEnabled: true })),
    })],
  ])('rejects %s', (_case, change) => {
    expect(parsesRelease(change(patchOnlyReleaseFixture()))).toBe(false);
  });

  it('rejects an addition recorded as a replacement', () => {
    const release = releaseFixture();
    expect(parsesRelease({
      ...release,
      entries: release.entries.map(({ entryId: id, kind, archivePath, contentHash, byteLength }) => ({
        entryId: id, kind, operation: 'replace', target: replacementTarget, archivePath, contentHash, byteLength,
      })),
    })).toBe(false);
  });

  it('reads shipped v6 bytes as additions', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV6);
    expect(decoded.schemaVersion).toBe(7);
    expect(decoded.data.build).toEqual(JSON.parse(frozenBuildV4));
    expect(decoded.data.entries).toEqual([expect.objectContaining({ entryId, operation: 'add', ordinal: 0 })]);
  });
});

describe('publication nested integrity boundaries', () => {
  const releaseEnvelope = () => packageReleaseCodec.encode(releaseFixture());

  it.each([
    ['a plan source lineage', () => {
      const plan = publicationBuildPlanCodec.encode(configuredPlan());
      return publicationBuildPlanCodec.safeDecode({
        ...plan,
        data: { ...plan.data, sourceLineage: { ...plan.data.sourceLineage, addedLineageField: true } },
      }).success;
    }],
    ['a build signature record', () => {
      const { build } = releaseFixture();
      return publicationBuildCodec.safeDecode({
        ...build,
        data: { ...build.data, signedManifest: { ...build.data.signedManifest, addedSignatureRecordField: true } },
      }).success;
    }],
    ['a ledger object descriptor', () => parsesLedger({
      ...assetObject(), object: { ...assetObject().object, addedDescriptorField: true },
    })],
    ['a ledger destination', () => parsesLedger({
      ...assetObject(), destination: { ...assetObject().destination, addedDestinationField: true },
    })],
    ['a release relation projection', () => {
      const envelope = releaseEnvelope();
      return packageReleaseCodec.safeDecode({
        ...envelope,
        data: { ...envelope.data, relations: [{ ...envelope.data.relations[0], addedRelationField: true }] },
      }).success;
    }],
    ['a release entry projection', () => {
      const envelope = releaseEnvelope();
      return packageReleaseCodec.safeDecode({
        ...envelope,
        data: { ...envelope.data, entries: [{ ...envelope.data.entries[0], addedEntryField: true }] },
      }).success;
    }],
    ['a release artifact projection', () => {
      const envelope = releaseEnvelope();
      return packageReleaseCodec.safeDecode({
        ...envelope,
        data: { ...envelope.data, artifact: { ...envelope.data.artifact, addedArtifactField: true } },
      }).success;
    }],
  ])('rejects an added field in %s', (_case, decodes) => {
    expect(decodes()).toBe(false);
  });
});

describe('publication compiler profile lineage', () => {
  it('preserves the historical v1 selector when a shipped v1 plan is read', () => {
    const historical = publicationBuildPlanEnvelopeSchemaV1.parse({ schemaVersion: 1, data: configuredPlan() });
    expect(publicationBuildPlanCodec.decode(historical).data.buildProfile).toEqual(historical.data.buildProfile);
  });

  it('admits compiler profile v2 in Plan v2 only', () => {
    const shippedProfile = publicationBuildPlanCodec.encode({ ...configuredPlan(), buildProfile: PUBLICATION_BUILD_PROFILE_V2 });
    expect(publicationBuildPlanEnvelopeSchemaV1.safeParse({ ...shippedProfile, schemaVersion: 1 }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({ ...shippedProfile, schemaVersion: 2 }).success).toBe(true);
  });

  it('encodes a current plan as v5 and never relabels it as a shipped version', () => {
    const current = publicationBuildPlanCodec.encode(currentPlan());
    expect(current.schemaVersion).toBe(5);
    expect(publicationBuildPlanCodec.safeDecode({ ...current, schemaVersion: 3 }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({ ...current, schemaVersion: 2 }).success).toBe(false);
    expect(publicationBuildPlanCodec.safeDecode({
      ...current,
      schemaVersion: 2,
      data: { ...current.data, buildProfile: PUBLICATION_BUILD_PROFILE_V2 },
    }).success).toBe(false);
  });

  it('keeps a current build and release out of shipped envelopes and roundtrips its build', () => {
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
    if (manifest.schemaVersion !== 4 || content.schemaVersion !== 4) throw new Error('Expected current fixture');
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';
    const presets = { [presetId]: { displayName: '起步', scope: 'partial' as const, values: { protagonist: { identity: '山中人' } } } };
    manifest.payload.openingPresets = presets;
    manifest.payload.ordering.openingPresetOrder = [presetId];
    content.data.openingPresets = presets;
    content.data.ordering.openingPresetOrder = [presetId];
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 7, data: release }).success).toBe(true);
    manifest.payload.openingPresets = { [presetId]: { ...presets[presetId], displayName: '变更' } };
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 7, data: release }).success).toBe(false);
  });

  it('keeps signed V1 manifests unchanged while reading historical release envelopes', () => {
    // Plan v1 froze compiler profile v1, whose images are release-keyed.
    const release = releaseFixture('profile-v1');
    const manifest = release.build.data.signedManifest.manifest;
    const source = release.authoringSnapshot.data.content;
    if (manifest.schemaVersion !== 3 || source.schemaVersion !== 4) throw new Error('Expected current fixture');
    const { contentVersion: ignoredTag, openingPresets: ignored, ordering, ...payload } = manifest.payload;
    const { openingPresetOrder: ignoredOrder, scriptOrder: ignoredScriptOrder, ...oldOrdering } = ordering;
    const { contentVersion: ignoredContentTag, openingPresets: ignoredContent, ordering: contentOrdering, ...sourceData } = source.data;
    const { openingPresetOrder: ignoredContentOrder, scriptOrder: ignoredContentScriptOrder, ...oldContentOrdering } = contentOrdering;
    const { contentVersion: ignoredReleaseTag, ...releaseData } = releaseWithoutOperations(release);
    void ignoredTag; void ignored; void ignoredOrder; void ignoredScriptOrder; void ignoredContentTag; void ignoredContent; void ignoredContentOrder; void ignoredContentScriptOrder; void ignoredReleaseTag;
    const oldManifest = { ...manifest, schemaVersion: 1, payload: { ...payload, ordering: oldOrdering } };
    const oldEntries = Object.fromEntries(Object.entries(sourceData.entries).map(([id, entry]) => {
      const { operation: _operation, ...addition } = entry as Readonly<Record<string, unknown>>;
      return [id, addition];
    }));
    const oldRelease = { ...releaseData, build: { schemaVersion: 1, data: { ...release.build.data, buildPlan: { ...release.build.data.buildPlan, schemaVersion: 1 }, signedManifest: { ...release.build.data.signedManifest, manifest: oldManifest } } }, authoringSnapshot: { schemaVersion: 1, data: { ...release.authoringSnapshot.data, content: { schemaVersion: 1, data: { ...sourceData, entries: oldEntries, ordering: oldContentOrdering } } } } };
    const normalized = packageReleaseCodec.decode({ schemaVersion: 1, data: oldRelease });
    expect(normalized.schemaVersion).toBe(7);
    expect(normalized.data.entries.map(({ operation }) => operation)).toEqual(['add']);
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
const frozenPlanBuildProfileV3Json = `{"contentCompiler":{"schemaVersion":3,"profile":"workshop-dymod-content-v3"},"archive":${frozenArchiveProfileJson}}`;
const frozenApprovalCatalogJson = `{"schemaVersion":1,"data":{"cardManifests":[],"packages":[]}}`;

const frozenPlanV1DataJson = `{"configuration":"configured","plannedReleaseId":"${ids.release}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","trustDomain":"preview","keyId":"workshop-preview-2026-01","buildProfile":${frozenPlanBuildProfileV1Json},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","approvalCatalog":${frozenApprovalCatalogJson},"approvalCatalogHash":"${hashes.catalog}","frozenAt":"${times.created}"}`;

const frozenPlanV2DataJson = `{"configuration":"configured","plannedReleaseId":"${ids.release}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","trustDomain":"preview","keyId":"workshop-preview-2026-01","buildProfile":${frozenPlanBuildProfileV2Json},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","approvalCatalog":${frozenApprovalCatalogJson},"approvalCatalogHash":"${hashes.catalog}","frozenAt":"${times.created}"}`;

const frozenPlanV3DataJson = `{"configuration":"configured","plannedReleaseId":"${ids.release}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","trustDomain":"preview","keyId":"workshop-preview-2026-01","buildProfile":${frozenPlanBuildProfileV3Json},"publicStoreIdentity":"workshop-preview-blob-public","publicOrigin":"${origin}","approvalCatalog":${frozenApprovalCatalogJson},"approvalCatalogHash":"${hashes.catalog}","frozenAt":"${times.created}"}`;

const frozenPlanV1 = `{"schemaVersion":1,"data":${frozenPlanV1DataJson}}`;
const frozenPlanV2 = `{"schemaVersion":2,"data":${frozenPlanV2DataJson}}`;
/** Plan v3 as shipped: compiler profile v3, whose images are release-keyed. */
const frozenPlanV3 = `{"schemaVersion":3,"data":${frozenPlanV3DataJson}}`;

const frozenSignedManifestV1Json = `{"manifest":${frozenManifestV1Json},"sha256":"${hashes.manifest}","byteLength":2048,"signature":{"algorithm":"Ed25519","keyId":"workshop-preview-2026-01","trustDomain":"preview"}}`;
const frozenSignedManifestV2Json = `{"manifest":${frozenManifestV2Json},"sha256":"${hashes.manifest}","byteLength":2048,"signature":{"algorithm":"Ed25519","keyId":"workshop-preview-2026-01","trustDomain":"preview"}}`;

const frozenBuildCommonJson = `"buildId":"${ids.build}","releasePublicationId":"${ids.releasePublication}","buildPlanHash":"${hashes.plan}","buildProfileHash":"${hashes.profile}","objectInventoryHash":"${hashes.inventory}","artifactObjectId":"${ids.artifactObject}","assetObjectIds":["${ids.object}"],"artifact":{"sha256":"${hashes.artifact}","byteLength":4096},"verification":"hostile_reader_verified","builtAt":"${times.finished}"`;

const frozenBuildV1 = `{"schemaVersion":1,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV1},"signedManifest":${frozenSignedManifestV1Json}}}`;
const frozenBuildV2 = `{"schemaVersion":2,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV1},"signedManifest":${frozenSignedManifestV2Json}}}`;
const frozenBuildV3 = `{"schemaVersion":3,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV2},"signedManifest":${frozenSignedManifestV2Json}}}`;
/** Build v4 as shipped: a profile-v3 plan that emitted Manifest v2 for entry-content 1. */
const frozenBuildV4 = `{"schemaVersion":4,"data":{${frozenBuildCommonJson},"buildPlan":${frozenPlanV3},"signedManifest":${frozenSignedManifestV2Json}}}`;

const frozenReleaseRelationsJson = `[{"relationKind":"dependency","targetKind":"component","targetId":"daoyuan.core","targetPackageRecordId":null,"versionRange":"^5.2.0"}]`;
const frozenReleaseEntriesJson = `[{"entryId":"${entryId}","kind":"worldbook","orderGroup":"worldbook","ordinal":0,"archivePath":"${frozenWorldbookArchivePath}","defaultEnabled":true,"contentHash":"${hashes.entry}","byteLength":512}]`;
const frozenReleaseArtifactJson = `{"access":"private","objectId":"${ids.artifactObject}","storeIdentity":"workshop-preview-blob-private","pathname":"${frozenArtifactPathname}","etag":"etag-preview-artifact-1","contentType":"application/octet-stream","sha256":"${hashes.artifact}","byteLength":4096}`;
const frozenReleaseAssetsJson = `[{"objectId":"${ids.object}","publicStoreIdentity":"workshop-preview-blob-public","pathname":"${frozenAssetPathname}","url":"${frozenAssetUrl}","downloadUrl":"${frozenAssetUrl}?download=1","etag":"etag-preview-asset-1","assetId":"${assetId}","label":"Snow","virtualPath":"assets/snow.webp","contentType":"image/webp","normalizerVersion":"static-lossless-webp-v3","blobId":"${assetBlobId}","sha256":"${assetSha}","mimeType":"image/webp","width":64,"height":64,"byteLength":128,"blurDataURL":"data:image/webp;base64,AAAA"}]`;

const frozenReleaseCommonJson = `"releaseId":"${ids.release}","releasePublicationId":"${ids.releasePublication}","sourceLineage":${frozenSourceLineageJson},"environment":"preview","authoringSnapshotHash":"${hashes.authoring}","relations":${frozenReleaseRelationsJson},"entries":${frozenReleaseEntriesJson},"artifact":${frozenReleaseArtifactJson},"assets":${frozenReleaseAssetsJson},"publishedAt":"${times.published}"`;

const frozenReleaseV1 = `{"schemaVersion":1,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV1},"authoringSnapshot":${frozenSnapshotV1}}}`;
const frozenReleaseV2 = `{"schemaVersion":2,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV2},"authoringSnapshot":${frozenSnapshotV2}}}`;
const frozenReleaseV3 = `{"schemaVersion":3,"data":{${frozenReleaseCommonJson},"build":${frozenBuildV3},"authoringSnapshot":${frozenSnapshotV2}}}`;
const frozenReleaseV5 = `{"schemaVersion":5,"data":{"contentVersion":1,${frozenReleaseCommonJson},"build":${frozenBuildV4},"authoringSnapshot":${frozenSnapshotV2}}}`;
const frozenReleaseV6 = `{"schemaVersion":6,"data":{"contentVersion":1,${frozenReleaseCommonJson},"build":${frozenBuildV4},"authoringSnapshot":${frozenSnapshotV2}}}`;

const frozenFailureV1 = `{"schemaVersion":1,"data":{"code":"PUBLICATION_INFRASTRUCTURE_FAILED","classification":"infrastructure","retryable":true,"safeMessage":"Publication infrastructure is temporarily unavailable"}}`;



describe('frozen publication failure bytes', () => {
  it('reads shipped v1 failure bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(publicationFailureCodec, frozenFailureV1);
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data.code).toBe('PUBLICATION_INFRASTRUCTURE_FAILED');
    expect(decoded.data.classification).toBe('infrastructure');
    expect(decoded.data.retryable).toBe(true);
  });
});

describe('frozen publication build plan bytes', () => {
  it('migrates shipped frozen v1 plan bytes to the v5 reader with the v1 compiler profile', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, frozenPlanV1);
    expect(decoded.schemaVersion).toBe(5);
    expect(decoded.data.approvalCatalog?.schemaVersion).toBe(1);
    expect(decoded.data.buildProfile.contentCompiler).toEqual({
      schemaVersion: 1,
      profile: 'workshop-dymod-content-v1',
    });
    expect(decoded.data.sourceLineage.baseReleaseId).toBeNull();
    expect(decoded.data.publicStoreIdentity).toBe('workshop-preview-blob-public');
  });

  it('reads frozen v2 plan bytes without reinterpreting their profile or catalog', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, frozenPlanV2);
    expect(decoded.schemaVersion).toBe(5);
    expect(decoded.data.approvalCatalog?.schemaVersion).toBe(1);
    expect(decoded.data.buildProfile.contentCompiler).toEqual({
      schemaVersion: 2,
      profile: 'workshop-dymod-content-v2',
    });
  });
});

describe('frozen archive profile limits in publication plans', () => {
  const shippedLimits = JSON.parse(frozenArchiveProfileJson).limits;

  it.each([
    ['v1', frozenPlanV1],
    ['v2', frozenPlanV2],
    ['v3', frozenPlanV3],
  ])('keeps the exact shipped v1 archive profile when a %s plan is read by the v4 reader', (_version, bytes) => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, bytes);
    expect(decoded.data.buildProfile.archive).toEqual(JSON.parse(frozenArchiveProfileJson));
  });

  it('keeps the shipped v1 archive limits in the v1 profile constant', () => {
    // The shipped constant is the frozen literal, not the current capacity.
    expect(DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits).toEqual(shippedLimits);
  });

  it('freezes the archive writer profile in new plans and reads every archive profile', () => {
    const v4Plan = (archive: typeof PUBLICATION_BUILD_PROFILE_V4.archive) => publicationBuildPlanCodec.encode({
      ...currentPlan(),
      buildProfile: { ...PUBLICATION_BUILD_PROFILE_V4, archive },
    });
    // New approvals record exactly the limits the content compiler enforced.
    expect(PUBLICATION_BUILD_PROFILE_V4.archive).toEqual(DYMOD_ARCHIVE_WRITER_PROFILE);
    expect(PUBLICATION_BUILD_PROFILE_V3.archive).toEqual(DYMOD_ARCHIVE_WRITER_PROFILE);
    for (const archive of [DYMOD_ARCHIVE_BUILD_PROFILE_V1, DYMOD_ARCHIVE_BUILD_PROFILE_V2, DYMOD_ARCHIVE_BUILD_PROFILE_V3]) {
      const encoded = v4Plan(archive);
      expect(encoded.schemaVersion).toBe(5);
      expect(publicationBuildPlanCodec.decode(encoded).data.buildProfile.archive).toEqual(archive);
    }
    // A shipped plan envelope never admits the larger profile.
    const current = v4Plan(DYMOD_ARCHIVE_BUILD_PROFILE_V2);
    expect(publicationBuildPlanCodec.safeDecode({
      schemaVersion: 2,
      data: { ...current.data, buildProfile: { ...PUBLICATION_BUILD_PROFILE_V2, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V2 } },
    }).success).toBe(false);
    // The profile is part of the plan identity: the larger limits hash differently.
    expect(canonicalJsonSha256({ ...PUBLICATION_BUILD_PROFILE_V4, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V2 }))
      .not.toBe(canonicalJsonSha256({ ...PUBLICATION_BUILD_PROFILE_V4, archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1 }));
  });

  it.each([
    ['archive profile v3', DYMOD_ARCHIVE_BUILD_PROFILE_V3, true],
    ['archive profile v2', DYMOD_ARCHIVE_BUILD_PROFILE_V2, true],
    ['archive profile v1', DYMOD_ARCHIVE_BUILD_PROFILE_V1, true],
    ['v1 limits labelled v2', { ...DYMOD_ARCHIVE_BUILD_PROFILE_V1, schemaVersion: 2 }, false],
    ['v2 limits labelled v3', { ...DYMOD_ARCHIVE_BUILD_PROFILE_V2, schemaVersion: 3 }, false],
    ['v2 limits labelled v1', { ...DYMOD_ARCHIVE_BUILD_PROFILE_V2, schemaVersion: 1 }, false],
    ['v2 with altered limits', {
      ...DYMOD_ARCHIVE_BUILD_PROFILE_V2,
      limits: { ...DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits, maxEntryDocumentBytes: 1 },
    }, false],
  ])('reads a v4 plan with %s only when version and limits match (%s)', (_case, archive, admitted) => {
    expect(publicationBuildPlanCodec.safeDecode({
      ...publicationBuildPlanCodec.encode(currentPlan()),
      data: { ...currentPlan(), buildProfile: { ...PUBLICATION_BUILD_PROFILE_V4, archive } },
    }).success).toBe(admitted);
  });
});

describe('frozen publication build bytes', () => {
  it('migrates shipped frozen v1 and v2 build bytes to the v6 reader and preserves the embedded plan', () => {
    const v1 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV1);
    expect(v1.schemaVersion).toBe(6);
    expect(v1.data.buildPlan.schemaVersion).toBe(1);
    expect(v1.data.signedManifest.manifest.schemaVersion).toBe(1);
    expect(v1.data.signedManifest.manifest.payload.package.id).toBe(packageId);

    const v2 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV2);
    expect(v2.schemaVersion).toBe(6);
    expect(v2.data.buildPlan.schemaVersion).toBe(1);
    expect(v2.data.signedManifest.manifest.schemaVersion).toBe(2);
    const v2Manifest = v2.data.signedManifest.manifest;
    if (v2Manifest.schemaVersion !== 2) throw new Error('Frozen v2 build bytes must carry a v2 manifest');
    expect(v2Manifest.payload.openingPresets[frozenPresetId])
      .toEqual({ displayName: '起步', scope: 'partial', values: { protagonist: { identity: '山中人' } } });
  });

  it('reads frozen v3 build bytes without reinterpreting them', () => {
    const v3 = decodeFrozenBytes(publicationBuildCodec, frozenBuildV3);
    expect(v3.schemaVersion).toBe(6);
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
  it('migrates shipped frozen v1 release bytes to the v7 reader and preserves the v1 nested envelopes', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV1);
    expect(decoded.schemaVersion).toBe(7);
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
    expect(decoded.schemaVersion).toBe(7);
    expect(decoded.data.build.schemaVersion).toBe(2);
    expect(decoded.data.build.data.signedManifest.manifest.schemaVersion).toBe(2);
    const content = decoded.data.authoringSnapshot.data.content;
    if (content.schemaVersion !== 2) throw new Error('Frozen v2 release bytes must carry a v2 snapshot');
    expect(content.data.ordering.openingPresetOrder).toEqual([frozenPresetId]);
  });

  it('reads frozen v3 release bytes without reinterpreting them', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV3);
    expect(decoded.schemaVersion).toBe(7);
    expect(decoded.data.build.schemaVersion).toBe(3);
    expect(decoded.data.build.data.buildPlan.schemaVersion).toBe(2);
    const content = decoded.data.authoringSnapshot.data.content;
    if (content.schemaVersion !== 2) throw new Error('Frozen v3 release bytes must carry a v2 snapshot');
    expect(content.data.openingPresets[frozenPresetId])
      .toEqual({ displayName: '起步', scope: 'partial', values: { protagonist: { identity: '山中人' } } });
  });
});

// ---------------------------------------------------------------------------
// Package-shared image keys: compiler profile v4, Plan v4, Build v5, Release v6.
// ---------------------------------------------------------------------------

const sharedAssetPathname = `packages/${ids.packageRecord}/assets/${assetSha}.webp`;
const otherSha = 'f'.repeat(64);

/** Manifest v3 and v4 share one payload; frozen Manifest v2 bytes add the v3 tag and script order. */
function frozenManifestJsonAt(schemaVersion: 3 | 4, pathname: string): string {
  return frozenSignedManifestV2Json
    .replace('"schemaVersion":2,"payload":{', `"schemaVersion":${schemaVersion},"payload":{"contentVersion":2,`)
    .replace('"styleOrder":[],"openingPresetOrder":', '"styleOrder":[],"scriptOrder":[],"openingPresetOrder":')
    .replace(frozenAssetPathname, pathname);
}

function buildBytes(
  schemaVersion: number,
  buildPlan: string,
  signedManifest: string,
): unknown {
  return JSON.parse(`{"schemaVersion":${schemaVersion},"data":{${frozenBuildCommonJson},"buildPlan":${buildPlan},"signedManifest":${signedManifest}}}`);
}

const planBytesAt = (schemaVersion: number, profile: 1 | 2 | 3 | 4) => frozenPlanV3
  .replace('"schemaVersion":3,"data"', `"schemaVersion":${schemaVersion},"data"`)
  .replace(
    '"schemaVersion":3,"profile":"workshop-dymod-content-v3"',
    `"schemaVersion":${profile},"profile":"workshop-dymod-content-v${profile}"`,
  );

describe('publication build plan v4', () => {
  it('reads shipped Plan v3 bytes unchanged as a release-keyed plan', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, frozenPlanV3);
    expect(decoded.schemaVersion).toBe(5);
    expect(decoded.data).toEqual(JSON.parse(frozenPlanV3).data);
    expect(publicationImagePathnameVersion(decoded.data.buildProfile)).toBe(1);
  });

  const decodePlan = (bytes: string) => publicationBuildPlanCodec.safeDecode(JSON.parse(bytes));

  it('admits compiler profile v4 only in a v4 plan', () => {
    expect(decodePlan(planBytesAt(3, 4)).success).toBe(false);
    // New approvals freeze profile v4.
    expect(PUBLICATION_BUILD_PROFILE_V4.contentCompiler).toEqual(DYMOD_CONTENT_COMPILER_PROFILE_V4);
  });

  it.each([
    [1, DYMOD_CONTENT_COMPILER_PROFILE_V1, 1],
    [2, DYMOD_CONTENT_COMPILER_PROFILE_V2, 1],
    [3, DYMOD_CONTENT_COMPILER_PROFILE_V3, 1],
    [4, DYMOD_CONTENT_COMPILER_PROFILE_V4, 2],
  ] as const)('reads compiler profile v%s in a v4 plan', (profile, expected, pathnameVersion) => {
    const decoded = decodePlan(planBytesAt(4, profile));
    if (!decoded.success) throw decoded.error;
    expect(decoded.data.data.buildProfile.contentCompiler).toEqual(expected);
    expect(publicationImagePathnameVersion(decoded.data.data.buildProfile)).toBe(pathnameVersion);
  });
});

describe('publication build plan without its approval catalog', () => {
  type PlanWire = { schemaVersion: number; data: Record<string, unknown> };
  const withoutCatalog = (bytes: string): PlanWire => {
    const plan: PlanWire = JSON.parse(bytes);
    delete plan.data.approvalCatalog;
    return plan;
  };
  const changed = (bytes: string, change: (plan: PlanWire) => void): PlanWire => {
    const plan = withoutCatalog(bytes);
    change(plan);
    return plan;
  };
  const decode = (plan: unknown) => publicationBuildPlanWithoutCatalogWireSchema.safeParse(plan);

  it.each([
    ['v1', frozenPlanV1, 1],
    ['v2', frozenPlanV2, 1],
    ['v3', frozenPlanV3, 1],
    ['v4 with compiler profile v4', planBytesAt(4, 4), 2],
  ] as const)('reads shipped Plan %s bytes without their catalog and keeps their image layout', (_version, bytes, pathnameVersion) => {
    const decoded = decode(withoutCatalog(bytes));
    if (!decoded.success) throw decoded.error;
    expect(decoded.data.data).toEqual(withoutCatalog(bytes).data);
    expect(publicationImagePathnameVersion(decoded.data.data.buildProfile)).toBe(pathnameVersion);
  });

  it.each([
    ['Plan v1 with compiler profile v2', planBytesAt(1, 2)],
    ['Plan v2 with compiler profile v3', planBytesAt(2, 3)],
    ['Plan v3 with compiler profile v4', planBytesAt(3, 4)],
  ])('rejects %s, a profile that version never admitted', (_case, bytes) => {
    expect(decode(withoutCatalog(bytes)).error?.issues[0]?.path)
      .toEqual(['data', 'buildProfile', 'contentCompiler', 'schemaVersion']);
  });

  it.each([
    ['an unknown envelope version', ['schemaVersion'], (plan: PlanWire) => { plan.schemaVersion = 6; }],
    ['no public origin', ['data', 'publicOrigin'], (plan: PlanWire) => { delete plan.data.publicOrigin; }],
    ['an unknown compiler profile', ['data', 'buildProfile', 'contentCompiler', 'profile'], (plan: PlanWire) => {
      plan.data.buildProfile = {
        contentCompiler: { schemaVersion: 3, profile: 'workshop-dymod-content-v9' },
        archive: JSON.parse(frozenArchiveProfileJson),
      };
    }],
    ['a trust domain outside its environment', ['data', 'trustDomain'], (plan: PlanWire) => {
      plan.data.trustDomain = 'production';
    }],
  ])('rejects a plan with %s', (_case, path, change) => {
    expect(decode(changed(frozenPlanV3, change)).error?.issues[0]?.path).toEqual(path);
  });

  it('strips additive root and data fields and a leftover catalog', () => {
    const plan: PlanWire = JSON.parse(frozenPlanV3);
    const decoded = decode({
      ...plan,
      additiveRoot: 'future-plan-reader',
      data: { ...plan.data, additiveData: { capability: 'future-plan-reader' } },
    });
    if (!decoded.success) throw decoded.error;
    expect(decoded.data).toEqual(withoutCatalog(frozenPlanV3));
  });

  it('rejects an unknown source lineage key, as the full reader does', () => {
    const addLineageKey = (plan: PlanWire) => {
      plan.data.sourceLineage = { ...plan.data.sourceLineage as object, additive: true };
    };
    expect(decode(changed(frozenPlanV3, addLineageKey)).success).toBe(false);
    const full: PlanWire = JSON.parse(frozenPlanV3);
    addLineageKey(full);
    expect(publicationBuildPlanCodec.safeDecode(full).success).toBe(false);
  });
});

describe('publication build v5', () => {
  const planV4ProfileV4 = planBytesAt(4, 4);
  const planV4ProfileV3 = planBytesAt(4, 3);
  const manifestV4 = frozenManifestJsonAt(4, sharedAssetPathname);
  const manifestV3 = frozenManifestJsonAt(3, frozenAssetPathname);

  it('reads shipped Build v4 bytes unchanged with their Plan v3 and Manifest v2', () => {
    const decoded = decodeFrozenBytes(publicationBuildCodec, frozenBuildV4);
    expect(decoded.schemaVersion).toBe(6);
    expect(decoded.data.buildPlan).toEqual(JSON.parse(frozenPlanV3));
    expect(decoded.data.signedManifest).toEqual(JSON.parse(frozenSignedManifestV2Json));
  });

  it.each([
    ['Build v5 signs Manifest v4 under Plan v4 profile v4', 5, planV4ProfileV4, manifestV4, true],
    // Build v4 is frozen with Plan v1-v3 and Manifest v1-v3.
    ['Build v4 refuses Plan v4 with Manifest v4', 4, planV4ProfileV4, manifestV4, false],
    ['Build v4 refuses Manifest v4 under Plan v3', 4, frozenPlanV3, manifestV4, false],
    ['Build v4 refuses Plan v4 with Manifest v2', 4, planV4ProfileV4, frozenSignedManifestV2Json, false],
    ['Build v4 reads Plan v3 with Manifest v3', 4, frozenPlanV3, manifestV3, true],
    // A release-keyed profile never signs Manifest v4, whatever plan version froze it.
    ['Build v5 refuses Manifest v4 under Plan v4 profile v3', 5, planV4ProfileV3, manifestV4, false],
    ['Build v5 refuses Manifest v4 under Plan v3', 5, frozenPlanV3, manifestV4, false],
    ['Build v5 refuses Manifest v4 under Plan v1', 5, frozenPlanV1, manifestV4, false],
    // Profile v4 down-levels an image-free release to Manifest v2 or v3.
    ['Build v5 reads Manifest v3 under Plan v4 profile v4', 5, planV4ProfileV4, manifestV3, true],
    ['Build v5 reads Manifest v2 under Plan v4 profile v4', 5, planV4ProfileV4, frozenSignedManifestV2Json, true],
  ])('%s', (_case, schemaVersion, plan, manifest, admitted) => {
    expect(publicationBuildCodec.safeDecode(buildBytes(schemaVersion, plan, manifest)).success).toBe(admitted);
  });
});

describe('publication build plan v5', () => {
  const embeddedCatalog = `"approvalCatalog":${frozenApprovalCatalogJson}`;
  const reference = `"approvalCatalogReference":{"catalogSchemaVersion":2,"cardManifestHashes":["${'a'.repeat(64)}"],"packages":[]}`;
  /** Plan v5 as an approval writes it: packages inline, CardManifests by stored hash. */
  const planV5Reference = planBytesAt(5, 4).replace(embeddedCatalog, reference);
  const planV4ProfileV4 = planBytesAt(4, 4);
  const manifestV4 = frozenManifestJsonAt(4, sharedAssetPathname);

  it('reads shipped Plan v4 bytes unchanged with their embedded catalog', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, planV4ProfileV4);
    expect(decoded.schemaVersion).toBe(5);
    expect(decoded.data).toEqual(JSON.parse(planV4ProfileV4).data);
  });

  it('reads a CardManifest reference only as Plan v5', () => {
    const decoded = decodeFrozenBytes(publicationBuildPlanCodec, planV5Reference);
    expect(decoded.data).toEqual(JSON.parse(planV5Reference).data);
    expect(decoded.data).not.toHaveProperty('approvalCatalog');
    expect(publicationBuildPlanCodec.safeDecode({ ...JSON.parse(planV5Reference), schemaVersion: 4 }).success)
      .toBe(false);
  });

  it.each([
    ['both catalog forms', planV5Reference.replace(reference, `${reference},${embeddedCatalog}`)],
    ['neither catalog form', planV5Reference.replace(`${reference},`, '')],
    ['a repeated CardManifest hash', planV5Reference.replace(`["${'a'.repeat(64)}"]`, `["${'a'.repeat(64)}","${'a'.repeat(64)}"]`)],
    ['no CardManifest', planV5Reference.replace(`["${'a'.repeat(64)}"]`, '[]')],
    ['a catalog v1 reference', planV5Reference.replace('"catalogSchemaVersion":2', '"catalogSchemaVersion":1')],
  ])('rejects a Plan v5 with %s', (_case, bytes) => {
    expect(publicationBuildPlanCodec.safeDecode(JSON.parse(bytes)).success).toBe(false);
  });

  it.each([
    ['Build v6 records Plan v5', 6, planV5Reference, true],
    ['Build v6 reads Plan v4', 6, planV4ProfileV4, true],
    // Build v5 is frozen with Plan v1-v4.
    ['Build v5 refuses Plan v5', 5, planV5Reference, false],
  ])('%s', (_case, schemaVersion, plan, admitted) => {
    expect(publicationBuildCodec.safeDecode(buildBytes(schemaVersion, plan, manifestV4)).success).toBe(admitted);
  });

  it('keeps Release v6 frozen with Build v1-v5', () => {
    const release = releaseWithoutOperations(releaseFixture());
    const build = (schemaVersion: number, buildPlan: string) => ({
      schemaVersion,
      data: { ...release.build.data, buildPlan: JSON.parse(buildPlan) },
    });
    const decodes = (schemaVersion: number, data: unknown) => packageReleaseCodec.safeDecode({ schemaVersion, data }).success;
    expect(decodes(6, { ...release, build: build(5, planV4ProfileV4) })).toBe(true);
    expect(decodes(6, { ...release, build: build(6, planV5Reference) })).toBe(false);
    expect(decodes(7, { ...releaseFixture(), build: build(6, planV5Reference) })).toBe(true);
  });
});

describe('PackageRelease v6 image layout', () => {
  /** Moves the release's one image to another pathname, consistently across every record. */
  function withAssetPathname(release: PackageReleasePrivateData, pathname: string): PackageReleasePrivateData {
    const moved = structuredClone(release);
    const url = publicationObjectUrl(origin, pathname);
    const [asset] = moved.assets;
    const [blob] = moved.build.data.signedManifest.manifest.payload.blobs;
    if (!asset || !blob) throw new Error('Expected one published image');
    Object.assign(asset, { pathname, url, downloadUrl: providerDownloadUrl(url) });
    blob.url = url;
    return moved;
  }

  it('reads shipped Release v5 bytes unchanged with their Build v4 and release-keyed image', () => {
    const decoded = decodeFrozenBytes(packageReleaseCodec, frozenReleaseV5);
    expect(decoded.schemaVersion).toBe(7);
    expect(decoded.data.build).toEqual(JSON.parse(frozenBuildV4));
    expect(decoded.data.assets.map(({ pathname }) => pathname)).toEqual([frozenAssetPathname]);
  });

  it('requires the package-shared pathname under compiler profile v4', () => {
    const release = releaseFixture('current');
    expect(release.build.schemaVersion).toBe(6);
    expect(release.build.data.signedManifest.manifest.schemaVersion).toBe(4);
    expect(release.assets[0]?.pathname).toBe(sharedAssetPathname);
    expect(release.build.data.signedManifest.manifest.payload.blobs[0]?.url)
      .toBe(`${origin}/packages/${ids.packageRecord}/assets/${assetSha}.webp`);
    expect(packageReleaseCodec.safeDecode(packageReleaseCodec.encode(release)).success).toBe(true);
    expect(packageReleasePrivateDataSchema.safeParse(
      withAssetPathname(release, frozenAssetPathname),
    ).success).toBe(false);
  });

  it('requires the release-keyed pathname under compiler profile v3', () => {
    const release = releaseFixture('profile-v3');
    expect(release.assets[0]?.pathname).toBe(frozenAssetPathname);
    expect(packageReleasePrivateDataSchema.safeParse(release).success).toBe(true);
    expect(packageReleasePrivateDataSchema.safeParse(
      withAssetPathname(release, sharedAssetPathname),
    ).success).toBe(false);
  });

  it('keeps Release v5 frozen with Build v1-v4', () => {
    const release = releaseWithoutOperations(releaseFixture('profile-v3'));
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 5, data: release }).success).toBe(false);
    expect(packageReleaseCodec.safeDecode({ schemaVersion: 6, data: release }).success).toBe(true);
  });
});

describe('publication records that carry no plan', () => {
  const otherPackageSharedPathname = `packages/${ids.targetPackageRecord}/assets/${assetSha}.webp`;
  const otherShaSharedPathname = `packages/${ids.packageRecord}/assets/${otherSha}.webp`;

  function ledgerAt(pathname: string) {
    const verified = assetObject('verified');
    const url = publicationObjectUrl(origin, pathname);
    return {
      ...verified,
      pathname,
      destination: { ...verified.destination, url, downloadUrl: providerDownloadUrl(url) },
    };
  }

  it.each([
    ['ledger', (pathname: string) => parsesLedger(ledgerAt(pathname))],
    ['cleanup item', (pathname: string) => parsesCleanupItem({ ...cleanupItem(), pathname })],
  ] as const)('accepts exactly the image\'s own release-keyed or package-shared %s pathname', (_record, parses) => {
    expect(parses(frozenAssetPathname)).toBe(true);
    expect(parses(sharedAssetPathname)).toBe(true);
    expect(parses(otherPackageSharedPathname)).toBe(false);
    expect(parses(otherShaSharedPathname)).toBe(false);
    expect(parses(frozenAssetPathname.replace(`/releases/${version}/`, '/releases/9.0.0/'))).toBe(false);
  });

  it('keeps an artifact pathname release-scoped', () => {
    const artifactPathname = releaseArtifactPathname(ids.packageRecord, version);
    expect(publicationObjectPathnameSchema.safeParse(artifactPathname).success).toBe(true);
    expect(publicationObjectPathnameSchema.safeParse(`packages/${ids.packageRecord}/artifact.dymod`).success)
      .toBe(false);
    expect(publicationObjectPathnameSchema.safeParse(sharedAssetPathname).success).toBe(true);
    expect(parsesLedger(artifactObject())).toBe(true);
    expect(parsesLedger({ ...artifactObject(), pathname: sharedAssetPathname })).toBe(false);
  });

  it('builds each layout and matches an image only to its own identity', () => {
    expect(releaseAssetPathname(1, ids.packageRecord, version, assetSha)).toBe(frozenAssetPathname);
    expect(releaseAssetPathname(2, ids.packageRecord, version, assetSha)).toBe(sharedAssetPathname);
    expect(isReleaseAssetPathname(sharedAssetPathname, ids.packageRecord, '2.0.0', assetSha)).toBe(true);
    expect(isReleaseAssetPathname(frozenAssetPathname, ids.packageRecord, '2.0.0', assetSha)).toBe(false);
    expect(isReleaseAssetPathname(otherPackageSharedPathname, ids.packageRecord, version, assetSha)).toBe(false);
  });
});
