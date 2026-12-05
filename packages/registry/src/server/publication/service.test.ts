import { createHash, generateKeyPairSync } from 'node:crypto';

import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';
import type { SubmissionContentData } from '@daoyuan/domain/submission/content';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { describe, expect, it, vi } from 'vitest';

import type { DymodSigningKeyring, DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  publicationBuildCodec,
  publicationObjectLedgerSchema,
} from '@daoyuan/publication/domain';
import {
  publicationBuildPlanCodec,
} from '@daoyuan/publication/domain/build-plan';
import type { PublicationFinalizationRead } from '@daoyuan/publication/server/persistence';
import type { RegistryPublicationContext } from './publication-context';
import {
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server/registry-publication-business-port';
import {
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  identifyRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import type {
  RegistryPostCasReconciliationState,
  RegistryPublicationHeadRead,
  RegistryReleasePackageProjectionRead,
  RegistryPublicationObjectRead,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
  RegistryPublicationSnapshotRead,
} from './persistence';
import type {
  PutWorkshopBlobInput,
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobPlatformPort,
  WorkshopBlobRead,
  WorkshopBlobStorePort,
  WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobBodyTimeoutError } from '@daoyuan/blob/workshop/server/errors';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createOpeningCatalog, type OpeningCatalog } from '../../../testing/opening-catalog-fixture';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';
import { projectReleaseThumbnail } from './release-projection';
import { createWorkshopRegistryPublicationService } from './service';

// The mocked projector stands in for the verified build facts, so the
// incoming document's opening presets are chosen here.
const projectorFixture = vi.hoisted(() => ({ openingPreset: false }));

vi.mock('./release-document-projector', async (importOriginal) => {
  const original = await importOriginal<typeof import('./release-document-projector')>();
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const entryId = 'entry_018f0000-0000-7000-8000-000000000010';
  const presetId = 'entry_018f0000-0000-7000-8000-000000000020';
  const withOpeningPreset = <Document extends { ordering: object }>(document: Document) => (
    projectorFixture.openingPreset
      ? {
        ...document,
        schemaVersion: 2,
        openingPresets: { [presetId]: { displayName: 'Service opening', scope: 'partial', values: { protagonist: { name: '林青' } } } },
        ordering: { ...document.ordering, openingPresetOrder: [presetId] },
      }
      : document
  );
  return {
    ...original,
    projectReleaseDocumentWireV1: () => withOpeningPreset({
      schemaVersion: 1,
      package: {
        type: 'mod',
        id: `mod:${publisherId}.service_fixture`,
        name: `${publisherId}.service_fixture`,
        version: '1.0.0',
        displayName: 'Service fixture',
        publisherId,
      },
      summary: 'Registry publication service fixture',
      tags: ['story'],
      artifact: {
        sha256: 'a'.repeat(64),
        byteLength: 1_024,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'regex',
          defaultEnabled: true,
          content: {
            id: '00000000-0000-4000-8000-000000000001',
            scriptName: 'Service fixture',
            disabled: false,
            runOnEdit: false,
            findRegex: 'fixture',
            trimStrings: [],
            replaceString: 'verified',
            placement: [1],
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
            markdownOnly: false,
            promptOnly: false,
          },
        },
      },
      ordering: { worldbookOrder: [], regexOrder: [entryId], styleOrder: [] },
      readme: '# Service fixture',
      styles: {},
      assets: {},
    }),
  };
});

vi.mock('@daoyuan/publication/server/verified-build-content', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/publication/server/verified-build-content')>(),
  readVerifiedPublicationArtifact: () => ({ entries: {}, styles: {}, readme: null }),
}));

const IDS = Object.freeze({
  publication: '018f0000-0000-7000-8000-000000000001',
  attempt: '018f0000-0000-7000-8000-000000000002',
  packageRecord: '018f0000-0000-7000-8000-000000000004',
  release: '018f0000-0000-7000-8000-000000000005',
  request: '018f0000-0000-7000-8000-000000000006',
  releaseObject: '018f0000-0000-7000-8000-000000000007',
  indexObject: '018f0000-0000-7000-8000-000000000008',
  snapshot: '018f0000-0000-7000-8000-000000000009',
  replayRequest: '018f0000-0000-7000-8000-00000000000a',
  replayObject: '018f0000-0000-7000-8000-00000000000b',
  retryAttempt: '018f0000-0000-7000-8000-00000000000c',
  approval: '018f0000-0000-7000-8000-00000000000e',
  submission: '018f0000-0000-7000-8000-00000000000f',
  workItem: '018f0000-0000-7000-8000-000000000010',
  sourceSnapshot: '018f0000-0000-7000-8000-000000000011',
  validationRun: '018f0000-0000-7000-8000-000000000012',
  build: '018f0000-0000-7000-8000-000000000013',
  artifactObject: '018f0000-0000-7000-8000-000000000014',
  cleanupOutbox: '018f0000-0000-7000-8000-000000000015',
  previousRequest: '018f0000-0000-7000-8000-000000000016',
  previousSnapshot: '018f0000-0000-7000-8000-000000000017',
  previousIndexObject: '018f0000-0000-7000-8000-000000000018',
  previousDirectoryObject: '018f0000-0000-7000-8000-000000000019',
});

const testPublicationBusinessPort = workshopRegistryPublicationBusinessPort;

const NOW = '2026-07-20T03:04:05.006Z';
const PUBLISHED_AT = '2026-07-20T03:00:00.000Z';

function thumbnailAsset(path: string, hashCharacter: string) {
  const sha256 = hashCharacter.repeat(64);
  return {
    label: path,
    path,
    pathname:
      `packages/${IDS.packageRecord}/releases/1.0.0/assets/${sha256}.webp`,
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId: `sha256:${sha256}` as const,
    sha256,
    byteLength: 512,
    mediaType: 'image/webp' as const,
    width: 16,
    height: 9,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
}

describe('Registry release thumbnail selection', () => {
  const firstAssetId = 'asset_018f0000-0000-7000-8000-000000000011';
  const secondAssetId = 'asset_018f0000-0000-7000-8000-000000000012';
  const coverAssetId = 'asset_018f0000-0000-7000-8000-000000000013';

  it('prefers the explicit cover regardless of asset identity order', () => {
    const cover = thumbnailAsset('assets/cover.webp', 'c');

    expect(projectReleaseThumbnail({
      [firstAssetId]: thumbnailAsset('assets/first.webp', 'a'),
      [coverAssetId]: cover,
    })).toEqual({
      pathname: cover.pathname,
      sha256: cover.sha256,
      byteLength: cover.byteLength,
      mediaType: cover.mediaType,
      width: cover.width,
      height: cover.height,
      blurDataURL: cover.blurDataURL,
    });
  });

  it('uses binary assetId order for image fallback and null only for no images', () => {
    const first = thumbnailAsset('assets/first.webp', 'a');

    expect(projectReleaseThumbnail({
      [secondAssetId]: thumbnailAsset('assets/second.webp', 'b'),
      [firstAssetId]: first,
    })).toMatchObject({
      pathname: first.pathname,
      sha256: first.sha256,
      blurDataURL: first.blurDataURL,
    });
    expect(projectReleaseThumbnail({})).toBeNull();
  });
});
const CONTENT_BASE = 'https://workshop-content.example/';
const PUBLIC_ASSET_ORIGIN = 'https://workshop-assets.example';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.service_fixture`;
const artifactPath = `packages/${IDS.packageRecord}/releases/1.0.0/artifact.dymod`;
const serviceEntryId = 'entry_018f0000-0000-7000-8000-000000000010';
const artifactSha256 = 'a'.repeat(64);
const inventoryHash = 'b'.repeat(64);

type Transaction = Readonly<{ id: number }>;
type PointerMode = 'normal' | 'lost-response' | 'previous-conflict' | 'unknown-conflict';


/** Validates frozen v1 source bytes through the codec's own historical branch. */
function parseV1PublicationSourceEnvelope(value: unknown) {
  const persisted = registrySnapshotPublicationSourceCodec.persistedSchema.parse(value);
  if (persisted.schemaVersion !== 1) throw new Error('Expected a v1 publication source');
  return persisted;
}

function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(value), 'utf8').digest('hex');
}

function bytesFromBody(body: PutWorkshopBlobInput['body']): Uint8Array {
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (Buffer.isBuffer(body)) return Uint8Array.from(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Test store accepts only bounded byte bodies');
}

function publicReadable(
  bytes: Uint8Array,
  metadata: WorkshopBlobMetadata<'public'>,
): WorkshopBlobRead<'public'> {
  return {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.from(bytes));
        controller.close();
      },
    }),
    metadata,
  };
}

function privateReadable(
  bytes: Uint8Array,
  metadata: WorkshopBlobMetadata<'private'>,
): WorkshopBlobRead<'private'> {
  return {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.from(bytes));
        controller.close();
      },
    }),
    metadata,
  };
}

function publicMetadata(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
): WorkshopBlobMetadata<'public'> {
  const url = `https://workshop-public.example/${pathname}`;
  return {
    pathname,
    url,
    downloadUrl: `${url}?download=1`,
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: `public-${sha256Canonical(Array.from(bytes))}`,
    size: bytes.byteLength,
    uploadedAt: new Date(NOW),
  };
}

function privateMetadata(bytes: Uint8Array, etag: string): WorkshopBlobMetadata<'private'> {
  return {
    pathname: 'workshop-private/registry/v1/current.json',
    url: 'https://private.example/current.json',
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'private, no-store',
    etag,
    size: bytes.byteLength,
    uploadedAt: new Date(NOW),
  };
}

function finalizationFixture(): PublicationFinalizationRead {
  const content = {
    contentVersion: dymodTestContentVersion,
    package: {
      type: 'mod' as const,
      id: packageId,
      name: `${publisherId}.service_fixture`,
      version: '1.0.0',
      displayName: 'Service fixture',
      publisherId,
    },
    summary: 'Registry publication service fixture',
    tags: ['story'] as ['story'],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [serviceEntryId]: {
        type: 'regex' as const,
        content: {
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: 'Service fixture',
          disabled: false,
          runOnEdit: false,
          findRegex: 'fixture',
          trimStrings: [],
          replaceString: 'verified',
          placement: [1 as const],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    },
    openingPresets: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [],
      regexOrder: [serviceEntryId],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: '# Service fixture',
    styles: {},
    assets: {},
  };
  const storedContent = createStoredSubmissionContent(content as SubmissionContentData).content;
  const submissionEnvelope = submissionContentCodec.encode(storedContent);
  const submissionIdentity = Object.freeze({
    hash: sha256Canonical(submissionEnvelope),
    bytes: Buffer.byteLength(
      requireCanonicalJson(submissionEnvelope),
      'utf8',
    ),
  });
  const approvalCatalog = Object.freeze({
    schemaVersion: 1 as const,
    data: { cardManifests: [], packages: [] },
  });
  const plan = {
    configuration: 'configured' as const,
    plannedReleaseId: IDS.release,
    sourceLineage: {
      releasePublicationId: IDS.publication,
      approvalDecisionId: IDS.approval,
      submissionId: IDS.submission,
      packageRecordId: IDS.packageRecord,
      workItemId: IDS.workItem,
      snapshotId: IDS.sourceSnapshot,
      snapshotHash: 'c'.repeat(64),
      validationRunId: IDS.validationRun,
      rulesetVersion: 'workshop-validation-v1',
      reportHash: 'e'.repeat(64),
      contentHash: submissionIdentity.hash,
      packageId,
      version: '1.0.0',
      baseReleaseId: null,
    },
    environment: 'preview' as const,
    trustDomain: 'preview' as const,
    keyId: 'workshop-preview-v1',
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public' as const,
    publicOrigin: PUBLIC_ASSET_ORIGIN,
    approvalCatalog,
    approvalCatalogHash: sha256Canonical(approvalCatalog),
    frozenAt: PUBLISHED_AT,
  };
  const planEnvelope = publicationBuildPlanCodec.encode(plan);
  const planHash = sha256Canonical(planEnvelope);
  // Manifest v2 predates script entries and their order.
  const { scriptOrder: _scriptOrder, ...manifestV2Ordering } = content.ordering;
  const manifest = {
    schemaVersion: 2 as const,
    payload: {
      package: content.package,
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      entries: {
        [serviceEntryId]: {
          type: 'regex' as const,
          path: `regex/${serviceEntryId}.json`,
          defaultEnabled: true,
        },
      },
      ordering: manifestV2Ordering,
      openingPresets: {},
      files: [{
        path: `regex/${serviceEntryId}.json`,
        sha256: 'f'.repeat(64),
        byteLength: 256,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: plan.keyId,
      value: 'A'.repeat(86),
    },
  };
  const buildData = publicationBuildCodec.currentSchema.shape.data.parse({
    buildId: IDS.build,
    releasePublicationId: IDS.publication,
    attemptId: IDS.attempt,
    buildPlan: planEnvelope,
    buildPlanHash: planHash,
    buildProfileHash: sha256Canonical(plan.buildProfile),
    objectInventoryHash: inventoryHash,
    artifactObjectId: IDS.artifactObject,
    assetObjectIds: [],
    signedManifest: {
      manifest,
      sha256: sha256Canonical(manifest),
      byteLength: Buffer.byteLength(requireCanonicalJson(manifest), 'utf8'),
      signature: {
        algorithm: 'Ed25519',
        keyId: plan.keyId,
        trustDomain: plan.trustDomain,
      },
    },
    artifact: { sha256: artifactSha256, byteLength: 1_024 },
    verification: 'hostile_reader_verified',
    builtAt: PUBLISHED_AT,
  });
  const buildEnvelope = publicationBuildCodec.encode(buildData);
  const artifact = publicationObjectLedgerSchema.parse({
    objectId: IDS.artifactObject,
    releasePublicationId: IDS.publication,
    ordinal: 0,
    buildPlanHash: planHash,
    objectInventoryHash: inventoryHash,
    owner: {
      packageRecordId: IDS.packageRecord,
      packageId,
      version: '1.0.0',
    },
    environment: 'preview',
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    publicOrigin: PUBLIC_ASSET_ORIGIN,
    pathname: artifactPath,
    object: {
      kind: 'artifact',
      sha256: artifactSha256,
      byteLength: 1_024,
    },
    status: 'verified',
    destination: {
      store: 'private',
      url: `https://private.example/${artifactPath}`,
      etag: 'artifact-etag',
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    },
    createdAt: PUBLISHED_AT,
    updatedAt: PUBLISHED_AT,
    writtenAt: PUBLISHED_AT,
    verifiedAt: PUBLISHED_AT,
  });
  if (
    artifact.status !== 'verified'
    || artifact.object.kind !== 'artifact'
  ) {
    throw new Error('Expected a complete verified artifact fixture');
  }
  const verifiedArtifact = Object.freeze({
    ...artifact,
    object: Object.freeze({
      ...artifact.object,
      sha256: artifact.object.sha256,
      byteLength: artifact.object.byteLength,
    }),
  }) satisfies PublicationFinalizationRead['artifact'];
  return Object.freeze({
    build: Object.freeze({
      data: buildData,
      envelope: buildEnvelope,
      hash: sha256Canonical(buildEnvelope),
    }),
    submissionContent: Object.freeze({
      data: submissionEnvelope.data,
      envelope: submissionEnvelope,
      hash: submissionIdentity.hash,
      payloadBytes: submissionIdentity.bytes,
    }),
    artifact: verifiedArtifact,
    assets: Object.freeze([]),
    relationPackageRecords: Object.freeze({}),
  });
}

function unsupported(): Promise<never> {
  return Promise.reject(new Error('Unexpected test port operation'));
}

function createHarness(options: Readonly<{
  pointerMode?: PointerMode;
  loseFirstPrepareResponse?: boolean;
  corruptOpeningDirectoryReadback?: boolean;
  /** The first directory readback stalls mid-body; later reads are exact. */
  interruptFirstOpeningDirectoryReadback?: boolean;
  changeSourceDuringUpload?: boolean;
  onArtifactRead?: () => void;
  readReleaseHistory?: () => RegistryReleasePackageProjectionRead['releases'];
  failFirstFinalization?: boolean;
  /** Publishes over a signed previous head whose Index carries this opening catalog. */
  previousOpeningCatalog?: OpeningCatalog;
  /** The incoming ReleaseDocument carries one opening preset. */
  incomingOpeningPreset?: boolean;
}> = {}) {
  projectorFixture.openingPreset = options.incomingOpeningPreset ?? false;
  const catalog = options.previousOpeningCatalog;
  let publicAvatarUrl: string | null = null;
  let publicProjectionRevision = 0;
  const pointerMode = options.pointerMode ?? 'normal';
  const keyPair = generateKeyPairSync('ed25519');
  const signingKey = Object.freeze({
    trustDomain: 'preview' as const,
    keyId: 'preview-registry-v1',
    privateKey: keyPair.privateKey,
  });
  const signingKeys: DymodSigningKeyring = Object.freeze({
    trustDomain: 'preview',
    activeKeyId: signingKey.keyId,
    keyIds: [signingKey.keyId],
    getActiveSigningKey: () => signingKey,
    getSigningKey: (keyId) => keyId === signingKey.keyId ? signingKey : undefined,
    requireSigningKey: (keyId) => {
      if (keyId === signingKey.keyId) return signingKey;
      throw new Error('missing key');
    },
  });
  const trustedPublicKeys: DymodTrustedPublicKeyRegistry = Object.freeze({
    trustDomain: 'preview',
    keyIds: [signingKey.keyId],
    getPublicKey: (keyId) => keyId === signingKey.keyId ? keyPair.publicKey : undefined,
  });

  let transactionId = 0;
  let transactionActive = false;
  const eligibilityTransactions: number[] = [];
  const runTransaction = async <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ): Promise<Result> => {
    const transaction = Object.freeze({ id: ++transactionId });
    transactionActive = true;
    try {
      return await operation(transaction);
    } finally {
      transactionActive = false;
    }
  };

  const mutations: Array<Readonly<{ name: string; transactionId: number }>> = [];
  const deferredCleanupOutboxIds: string[] = [];
  const readyTransactions: number[] = [];
  let finalization = finalizationFixture();
  let eligibilityCheckCount = 0;
  let failEligibilityAt: number | null = null;
  const lockFinalization = async () => {
    return {
      ok: true as const,
      value: { publishedAt: PUBLISHED_AT },
    };
  };
  let failFinalization = options.failFirstFinalization ?? false;
  const publicationPersistence = {
    assertCurrentAttempt: async () => ({ ok: true as const, value: undefined }),
    readRegistryHandoffFence: async (_transaction, address) => ({ ok: true as const, value: address }),
    readFinalization: async () => ({ ok: true as const, value: finalization }),
    lockCurrentEligibility: async (transaction: Transaction) => {
      eligibilityCheckCount += 1;
      eligibilityTransactions.push(transaction.id);
      if (eligibilityCheckCount === failEligibilityAt) {
        return { ok: false as const, code: 'state_conflict' as const };
      }
      return { ok: true as const, value: { state: 'eligible' as const } };
    },
    lockFinalization,
    // Relocks the current frozen facts, so a source changed mid-run diverges.
    relockFinalization: async () => ({ ok: true as const, value: finalization }),
    async finalizeReleasePostCas(transaction, _record, finalizeRegistry) {
      if (failFinalization) {
        failFinalization = false;
        throw new Error('DB commit interrupted after pointer CAS');
      }
      mutations.push({ name: 'core.finalize', transactionId: transaction.id });
      return { ok: true as const, value: {
        materialized: { releaseId: IDS.release, changed: true },
        registry: await finalizeRegistry(),
        completed: {
          releaseId: IDS.release,
          changed: true,
          cleanupOutboxIds: [IDS.cleanupOutbox],
        },
      } };
    },
    recordFailure: async (transaction: Transaction) => {
      mutations.push({ name: 'core.record_failure', transactionId: transaction.id });
      return { ok: true as const, value: { changed: true } };
    },
  } satisfies RegistryPublicationContext<Transaction>['publicationPersistence'];

  let pointer: Readonly<{ bytes: Uint8Array; etag: string }> | null = null;
  let nextPointerEtag = 1;
  const setPointer = (bytes: Uint8Array) => {
    const stored = { bytes: Uint8Array.from(bytes), etag: `pointer-${nextPointerEtag++}` };
    pointer = stored;
    return stored;
  };
  const previousSnapshot = catalog === undefined ? null : (() => {
    const signed = createEd25519RegistrySnapshotDescriptorSignerV1(signingKey).sign({
      trustDomain: 'preview',
      generation: '1',
      createdAtEpochMilliseconds: Date.parse(PUBLISHED_AT),
      contentBaseUrl: CONTENT_BASE,
      indexIdentity: {
        sha256: catalog.verifiedIndex.identity.sha256,
        byteLength: catalog.verifiedIndex.identity.byteLength,
      },
    });
    const published = setPointer(signed.identity.bytes);
    return {
      snapshotId: IDS.previousSnapshot,
      requestId: IDS.previousRequest,
      previousSnapshotId: null,
      environment: 'preview',
      trustDomain: 'preview',
      generation: '1',
      sourceHash: 'd'.repeat(64),
      indexObjectId: IDS.previousIndexObject,
      openingDirectoryObjectId: IDS.previousDirectoryObject,
      indexPathname: signed.descriptor.indexPath,
      indexSha256: signed.descriptor.indexSha256,
      indexByteLength: signed.descriptor.indexByteLength,
      status: 'published',
      descriptor: signed.descriptor,
      descriptorHash: signed.identity.sha256,
      expectedCurrentEtag: null,
      expectedHeadRevision: null,
      publishedPointerEtag: published.etag,
      objectsVerifiedAt: PUBLISHED_AT,
      publishedAt: PUBLISHED_AT,
      failedAt: null,
      failure: null,
      recordedAt: PUBLISHED_AT,
      updatedAt: PUBLISHED_AT,
    } satisfies RegistryPublicationSnapshotRead;
  })();

  let request: RegistryPublicationRequestRead | null = null;
  let releaseObject: RegistryPublicationObjectRead | null = null;
  let indexObject: RegistryPublicationObjectRead | null = null;
  let openingDirectoryObject: RegistryPublicationObjectRead | null = null;
  let snapshot: RegistryPublicationSnapshotRead | null = null;
  let head: RegistryPublicationHeadRead | null = previousSnapshot === null ? null : {
    trustDomain: 'preview',
    environment: 'preview',
    snapshotId: previousSnapshot.snapshotId,
    generation: previousSnapshot.generation,
    indexPathname: previousSnapshot.indexPathname,
    indexSha256: previousSnapshot.indexSha256,
    descriptorHash: previousSnapshot.descriptorHash,
    currentEtag: previousSnapshot.publishedPointerEtag,
    revision: 0,
    updatedAt: PUBLISHED_AT,
  };
  let didLosePrepareResponse = false;
  const preparedIdempotencyKeys: string[] = [];
  const publisherDisplayName = 'Fixture publisher';

  const objectBase = (
    objectId: string,
    kind: 'index' | 'release_document' | 'opening_directory',
    pathname: string,
    canonicalSha256: string,
    canonicalByteLength: number,
  ): RegistryPublicationObjectRead => ({
    objectId,
    environment: 'preview',
    trustDomain: 'preview',
    storeIdentity: 'workshop-preview-blob-public',
    kind,
    releasePublicationId: kind === 'release_document' ? IDS.publication : null,
    plannedReleaseId: kind === 'release_document' ? IDS.release : null,
    pathname,
    canonicalSha256,
    canonicalByteLength,
    representationSha256: canonicalSha256,
    representationByteLength: canonicalByteLength,
    mediaType: 'application/json',
    contentEncoding: null,
    status: 'planned',
    url: null,
    etag: null,
    writtenAt: null,
    verifiedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  });

  const registryPersistence = {
    lockNonterminalReleaseRequest: async (_transaction, input) => {
      if (
        request === null
        || request.releasePublicationId !== input.releasePublicationId
        || request.kind !== 'release_published'
        || (request.status !== 'pending' && request.status !== 'running')
        || request.plannedReleaseId === null
      ) return { status: 'none' as const };
      return {
        status: 'found' as const,
        request: {
          ...request,
          kind: request.kind,
          status: request.status,
          releasePublicationId: request.releasePublicationId,
          plannedReleaseId: request.plannedReleaseId,
        },
      };
    },
    prepareRequest: async (_transaction, input) => {
      preparedIdempotencyKeys.push(input.idempotencyKey);
      const decoded = registrySnapshotPublicationSourceCodec.decode(input.sourceEnvelope);
      if (request !== null && request.idempotencyKey !== input.idempotencyKey) {
        if (request.status !== 'failed') throw new Error('unexpected concurrent request');
        request = null;
        releaseObject = null;
        indexObject = null;
        snapshot = null;
      }
      if (request === null) {
        if (decoded.data.kind !== 'release_published') throw new Error('fixture kind');
        const releaseDocument = decoded.data.release.releaseDocument;
        request = {
          requestId: input.requestId,
          environment: input.environment,
          trustDomain: input.trustDomain,
          kind: decoded.data.kind,
          idempotencyKey: input.idempotencyKey,
          packageRecordId: decoded.data.package.packageRecordId,
          releaseId: null,
          releasePublicationId: decoded.data.releasePublicationId,
          plannedReleaseId: decoded.data.plannedReleaseId,
          sourceAvailabilityRevision: null,
          sourceChangedAt: input.sourceChangedAt,
          sourceEnvelope: input.sourceEnvelope,
          source: decoded.data,
          sourceHash: sha256Canonical(input.sourceEnvelope),
          status: 'pending',
          allocatedGeneration: null,
          failure: null,
          completedAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        };
        releaseObject = objectBase(
          input.releaseDocumentObjectId!,
          'release_document',
          releaseDocument.pathname,
          releaseDocument.sha256,
          releaseDocument.byteLength,
        );
      } else {
        expect(input.idempotencyKey).toBe(request.idempotencyKey);
        expect(requireCanonicalJson(input.sourceEnvelope)).toBe(
          requireCanonicalJson(request.sourceEnvelope),
        );
      }
      const result = { changed: request.requestId === input.requestId, request, releaseDocumentObject: releaseObject };
      if (options.loseFirstPrepareResponse && !didLosePrepareResponse) {
        didLosePrepareResponse = true;
        throw new Error('prepare response lost after commit');
      }
      return result;
    },
    startRequest: async (_transaction, requestId) => {
      if (request?.requestId !== requestId || request.status === 'succeeded' || request.status === 'failed') return null;
      request = { ...request, status: 'running', allocatedGeneration: request.allocatedGeneration ?? (head === null ? '1' : '2') };
      return request;
    },
    readPendingRequestIds: async () => request !== null && (request.status === 'pending' || request.status === 'running') ? [request.requestId] : [],
    readReadySnapshotRequestId: async () => snapshot?.status === 'ready' ? snapshot.requestId : null,
    isSuperseded: unsupported,
    readCurrentPackageSource: unsupported,
    completeWithoutPublishing: unsupported,
    readRequest: async (_transaction, requestId) => request?.requestId === requestId ? request : null,
    readRequestByIdempotencyKey: async (_transaction, input) => (
      request?.idempotencyKey === input.idempotencyKey ? request : null
    ),
    readHead: async () => head,
    readSnapshotByRequest: async (_transaction, requestId) => (
      snapshot?.requestId === requestId ? snapshot : null
    ),
    readSnapshot: async (_transaction, snapshotId) => {
      if (snapshot?.snapshotId === snapshotId) return snapshot;
      return previousSnapshot?.snapshotId === snapshotId ? previousSnapshot : null;
    },
    readObject: async (_transaction, objectId) => {
      if (releaseObject?.objectId === objectId) return releaseObject;
      if (indexObject?.objectId === objectId) return indexObject;
      if (openingDirectoryObject?.objectId === objectId) return openingDirectoryObject;
      return null;
    },
    readReleaseDocumentObject: async () => {
      if (releaseObject === null) throw new Error('missing ReleaseDocument object');
      return releaseObject;
    },
    planIndexSnapshot: async (_transaction, input) => {
      if (request === null || request.allocatedGeneration === null) throw new Error('missing claim');
      if (snapshot !== null && (
        snapshot.indexSha256 !== input.indexSha256
        || snapshot.indexByteLength !== input.indexByteLength
      )) throw new Error('Registry request already owns a different snapshot plan');
      const pathname = `workshop-static/registry/v1/indexes/${input.indexSha256}.json`;
      indexObject ??= objectBase(
        input.indexObjectId,
        'index',
        pathname,
        input.indexSha256,
        input.indexByteLength,
      );
      if (input.openingDirectory) openingDirectoryObject ??= objectBase(input.openingDirectory.objectId, 'opening_directory', input.openingDirectory.pathname, input.openingDirectory.sha256, input.openingDirectory.byteLength);
      const plannedSnapshot: RegistryPublicationSnapshotRead = snapshot ?? {
        snapshotId: input.snapshotId,
        requestId: request.requestId,
        previousSnapshotId: head?.snapshotId ?? null,
        environment: 'preview',
        trustDomain: 'preview',
        generation: request.allocatedGeneration,
        sourceHash: request.sourceHash,
        indexObjectId: indexObject.objectId,
        openingDirectoryObjectId: openingDirectoryObject?.objectId ?? null,
        indexPathname: pathname,
        indexSha256: input.indexSha256,
        indexByteLength: input.indexByteLength,
        status: 'building',
        descriptor: null,
        descriptorHash: null,
        expectedCurrentEtag: head?.currentEtag ?? null,
        expectedHeadRevision: head?.revision ?? null,
        publishedPointerEtag: null,
        objectsVerifiedAt: null,
        publishedAt: null,
        failedAt: null,
        failure: null,
        recordedAt: NOW,
        updatedAt: NOW,
      };
      snapshot = plannedSnapshot;
      return { changed: true, request, head, indexObject, openingDirectoryObject, snapshot: plannedSnapshot };
    },
    recordObjectWritten: async (_transaction, input) => {
      const candidate = input.objectId === releaseObject?.objectId ? releaseObject : input.objectId === openingDirectoryObject?.objectId ? openingDirectoryObject : indexObject;
      if (candidate === null) throw new Error('missing object');
      const updated = { ...candidate, status: 'written' as const, url: input.url, etag: input.etag, writtenAt: NOW };
      if (candidate.kind === 'release_document') releaseObject = updated;
      else if (candidate.kind === 'opening_directory') openingDirectoryObject = updated;
      else indexObject = updated;
      return updated;
    },
    recordObjectVerified: async (_transaction, input) => {
      const candidate = input.objectId === releaseObject?.objectId ? releaseObject : input.objectId === openingDirectoryObject?.objectId ? openingDirectoryObject : indexObject;
      if (candidate === null) throw new Error('missing object');
      const updated = { ...candidate, status: 'verified' as const, verifiedAt: NOW };
      if (candidate.kind === 'release_document') releaseObject = updated;
      else if (candidate.kind === 'opening_directory') openingDirectoryObject = updated;
      else indexObject = updated;
      return updated;
    },
    recordSnapshotReady: async (transaction, input) => {
      readyTransactions.push(transaction.id);
      if (snapshot === null) throw new Error('missing snapshot');
      const descriptor = registrySnapshotDescriptorWireSchemaV1.parse(input.descriptorEnvelope);
      snapshot = {
        ...snapshot,
        status: 'ready',
        descriptor,
        descriptorHash: sha256Canonical(descriptor),
        objectsVerifiedAt: NOW,
      };
      return snapshot;
    },
    recordPreCasFailure: async (transaction) => {
      mutations.push({ name: 'registry.record_failure', transactionId: transaction.id });
      if (request === null) throw new Error('missing request');
      request = { ...request, status: 'failed' };
      if (snapshot !== null) snapshot = { ...snapshot, status: 'failed' };
      return { changed: true };
    },
    readPostCasReconciliationState: async (): Promise<RegistryPostCasReconciliationState> => {
      if (request === null || snapshot === null || indexObject === null) throw new Error('missing state');
      return {
        state: request.status === 'succeeded' ? 'already_finalized' : 'ready_for_finalize',
        request,
        snapshot,
        expectedPreviousSnapshot: snapshot.previousSnapshotId === null ? null : previousSnapshot,
        head,
        indexObject,
        releaseDocumentObject: releaseObject,
      };
    },
    readReleasePackageProjection: async () => ({
      packageRecordId: IDS.packageRecord,
      packageId,
      type: 'mod' as const,
      publisher: {
        publisherId,
        currentDisplayName: publisherDisplayName,
        currentAvatarUrl: publicAvatarUrl,
      },
      releases: options.readReleaseHistory?.() ?? [],
      availability: 'available' as const,
      availabilityRevision: 0,
      availabilityUpdatedAt: NOW,
      publisherAuthority: {
        type: 'mod' as const,
        publisher: {
          publisherId,
          publicProjectionRevision,
          publicProjectionChangedAt: NOW,
        },
      },
    }),
    lockPackageWithdrawalReservation: unsupported,
    hasPublishedReleases: async () => false,
    readConsumerCacheRequests: unsupported,
    readConsumerCachePackages: unsupported,
    finalizePostCas: async (transaction, input) => {
      mutations.push({ name: 'registry.finalize', transactionId: transaction.id });
      if (request === null || snapshot === null) throw new Error('missing state');
      const publishedSnapshot: RegistryPublicationSnapshotRead = {
        ...snapshot,
        status: 'published',
        publishedPointerEtag: input.currentEtag,
        publishedAt: NOW,
      };
      snapshot = publishedSnapshot;
      request = { ...request, status: 'succeeded', releaseId: IDS.release, completedAt: NOW };
      head = {
        trustDomain: 'preview',
        environment: 'preview',
        snapshotId: publishedSnapshot.snapshotId,
        generation: publishedSnapshot.generation,
        indexPathname: publishedSnapshot.indexPathname,
        indexSha256: publishedSnapshot.indexSha256,
        descriptorHash: publishedSnapshot.descriptorHash!,
        currentEtag: input.currentEtag,
        revision: (head?.revision ?? 0) + 1,
        updatedAt: NOW,
      };
      return { changed: true, generation: publishedSnapshot.generation };
    },
  } satisfies RegistryPublicationPersistence<Transaction>;

  const publicObjects = new Map<string, Readonly<{
    bytes: Uint8Array;
    metadata: WorkshopBlobMetadata<'public'>;
  }>>();
  const seedPublicObject = (pathname: string, bytes: Uint8Array) => {
    publicObjects.set(pathname, { bytes, metadata: publicMetadata(pathname as ServerOwnedBlobPathname, bytes) });
  };
  if (catalog !== undefined && previousSnapshot !== null) {
    seedPublicObject(previousSnapshot.indexPathname, catalog.verifiedIndex.identity.bytes);
    seedPublicObject(catalog.index.openingDirectory!.pathname, catalog.directory.identity.bytes);
    for (const [pathname, bytes] of catalog.documents) seedPublicObject(pathname, bytes);
  }
  const publicReads: string[] = [];
  let interruptDirectoryReadback = options.interruptFirstOpeningDirectoryReadback ?? false;
  const publicStore = {
    access: 'public',
    get: async (pathname) => {
      publicReads.push(pathname);
      const stored = publicObjects.get(pathname);
      if (stored && options.corruptOpeningDirectoryReadback && pathname.includes('/opening-directories/')) {
        const changed = Uint8Array.from(stored.bytes); changed[0] = 0x20;
        return publicReadable(changed, stored.metadata);
      }
      if (stored && interruptDirectoryReadback && pathname.includes('/opening-directories/')) {
        interruptDirectoryReadback = false;
        return {
          metadata: stored.metadata,
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.error(new WorkshopBlobBodyTimeoutError(45_000));
            },
          }),
        };
      }
      return stored === undefined ? null : publicReadable(stored.bytes, stored.metadata);
    },
    head: async (pathname) => publicObjects.get(pathname)?.metadata ?? null,
    put: async (input) => {
      const bytes = bytesFromBody(input.body);
      const metadata = publicMetadata(input.pathname, bytes);
      publicObjects.set(input.pathname, { bytes: Uint8Array.from(bytes), metadata });
      if (options.changeSourceDuringUpload && input.pathname.endsWith('/release-document.json')) {
        finalization = { ...finalization, submissionContent: { ...finalization.submissionContent, hash: '0'.repeat(64) } };
      }
      return {
        pathname: metadata.pathname,
        url: metadata.url,
        downloadUrl: metadata.downloadUrl,
        contentType: metadata.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      };
    },
    delete: async (pathname) => { publicObjects.delete(pathname); },
  } satisfies WorkshopBlobStorePort<'public'>;
  const blobPlatform = {
    environment: 'preview',
    publicStore,
    privateStore: {
      access: 'private',
      get: async () => {
        if (transactionActive) throw new Error('Artifact I/O must run outside the transaction');
        options.onArtifactRead?.();
        return {
        metadata: { pathname: finalization.artifact.pathname, url: finalization.artifact.destination.url,
          size: finalization.artifact.object.byteLength, etag: finalization.artifact.destination.etag,
          contentType: finalization.artifact.destination.contentType, contentDisposition: 'attachment',
          cacheControl: 'private', uploadedAt: new Date(NOW) },
        stream: new ReadableStream<Uint8Array>({ start(controller) {
          controller.enqueue(new Uint8Array(finalization.artifact.object.byteLength)); controller.close();
        } }),
        };
      },
      head: unsupported,
      put: unsupported,
      delete: unsupported,
    },
  } satisfies WorkshopBlobPlatformPort;

  const createIfAbsent = vi.fn<WorkshopRegistryCurrentPointerStorePort['createIfAbsent']>(
    async (input) => {
      const targetBytes = bytesFromBody(input.body);
      if (pointerMode === 'unknown-conflict') {
        const target = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(targetBytes);
        const unknown = createEd25519RegistrySnapshotDescriptorSignerV1(signingKey).sign({
          trustDomain: 'preview',
          generation: '999',
          createdAtEpochMilliseconds: Date.parse(NOW),
          contentBaseUrl: CONTENT_BASE,
          indexIdentity: {
            sha256: target.wire.indexSha256,
            byteLength: target.wire.indexByteLength,
          },
        });
        setPointer(unknown.identity.bytes);
        return { status: 'conflict' as const };
      }
      if (pointerMode === 'previous-conflict') {
        return { status: 'conflict' as const };
      }
      const committed = setPointer(targetBytes);
      if (pointerMode === 'lost-response') {
        throw new Error('current pointer response timed out after commit');
      }
      return {
        status: 'created' as const,
        blob: {
          pathname: 'workshop-private/registry/v1/current.json',
          url: 'https://private.example/current.json',
          contentType: 'application/json',
          contentDisposition: 'inline',
          etag: committed.etag,
        },
      };
    },
  );
  const pointerStore = {
    readFresh: async () => pointer === null
      ? null
      : privateReadable(pointer.bytes, privateMetadata(pointer.bytes, pointer.etag)),
    createIfAbsent,
    compareAndSwap: async (input) => {
      if (pointer?.etag !== input.expectedEtag) return { status: 'conflict' as const };
      const committed = setPointer(bytesFromBody(input.body));
      return {
        status: 'swapped' as const,
        blob: {
          pathname: 'workshop-private/registry/v1/current.json',
          url: 'https://private.example/current.json',
          contentType: 'application/json',
          contentDisposition: 'inline',
          etag: committed.etag,
        },
      };
    },
  } satisfies WorkshopRegistryCurrentPointerStorePort;

  const generatedIds = [
    IDS.request,
    IDS.releaseObject,
    IDS.indexObject,
    IDS.snapshot,
    '018f0000-0000-7000-8000-000000000099',
    IDS.replayRequest,
    IDS.replayObject,
  ];
  let generatedIdIndex = 0;
  const service = createWorkshopRegistryPublicationService({
    registryPersistence,
    publicationPersistence,
    runTransaction,
    blobPlatform,
    currentPointerStore: pointerStore,
    signingKeys,
    trustedPublicKeys,
    contentBaseUrl: CONTENT_BASE,
    publicationBusiness: testPublicationBusinessPort,
    loadCardManifests: async () => Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]),
    deferCleanupOutbox: (outboxId) => {
      if (transactionActive) throw new Error('Cleanup Outbox deferred before commit');
      deferredCleanupOutboxIds.push(outboxId);
    },
    generateId: () => generatedIds[generatedIdIndex++]!,
    now: () => NOW,
  });
  const fence = {
    releasePublicationId: IDS.publication,
    attemptId: IDS.attempt,
  };
  const retryFence = {
    releasePublicationId: IDS.publication,
    attemptId: IDS.retryAttempt,
  };
  return {
    service,
    fence,
    retryFence,
    mutations,
    deferredCleanupOutboxIds,
    readyTransactions,
    getRequest: () => request,
    advanceAvatar: () => { publicAvatarUrl = 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128'; publicProjectionRevision += 1; },
    restoreV2RequestSource: () => {
      if (request?.source.kind !== 'release_published') throw new Error('missing release request');
      const source = request.source;
      // Source v2 release projections predate script counts.
      const historicalRelease = ({ contentVersion, ...release }: typeof source.release) => {
        const { scriptEntries, ...counts } = release.counts;
        if (contentVersion !== 1 || scriptEntries !== 0) throw new Error('V2 fixture cannot contain script entries');
        return { ...release, counts };
      };
      const sourceEnvelope = { schemaVersion: 2, data: {
        ...source,
        release: historicalRelease(source.release),
        targetPackage: { ...source.targetPackage, releases: source.targetPackage.releases.map(historicalRelease) },
      } };
      request = { ...request, sourceEnvelope, sourceHash: sha256Canonical(sourceEnvelope), source: registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data };
    },
    restoreV1RequestSource: () => {
      if (request?.source.kind !== 'release_published') throw new Error('missing release request');
      const source = request.source;
      const historicalRelease = ({ contentVersion, ...release }: typeof source.release) => {
        const { openingPresets, scriptEntries, ...counts } = release.counts;
        if (openingPresets !== 0) throw new Error('V1 fixture cannot contain opening presets');
        if (contentVersion !== 1 || scriptEntries !== 0) throw new Error('V1 fixture cannot contain script entries');
        return { ...release, counts };
      };
      // Model bytes frozen by the previous deployment. The real persistence
      // reader checks their original hash and separately normalizes the data.
      const sourceEnvelope = parseV1PublicationSourceEnvelope({
        schemaVersion: 1,
        data: {
          ...source,
          release: historicalRelease(source.release),
          targetPackage: {
            ...source.targetPackage,
            releases: source.targetPackage.releases.map(historicalRelease),
          },
        },
      });
      request = {
        ...request,
        sourceEnvelope,
        sourceHash: sha256Canonical(sourceEnvelope),
        source: registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data,
      };
    },
    restoreV1IndexPlan: async () => {
      if (request === null) throw new Error('missing request');
      const requestId = request.requestId;
      const source = parseV1PublicationSourceEnvelope(request.sourceEnvelope).data;
      if (source.kind !== 'release_published') throw new Error('missing release source');
      const index = await identifyRegistryCanonicalJson(registryIndexWireSchemaV1, {
        schemaVersion: 1,
        cardManifests: await Promise.all([
          loadPublishedCardManifest('5.1.0'),
          loadPublishedCardManifest('5.2.0'),
        ]),
        packages: [source.targetPackage],
      });
      await runTransaction(transaction => registryPersistence.startRequest(transaction, requestId));
      await runTransaction((transaction) => registryPersistence.planIndexSnapshot(transaction, {
        requestId,
        indexObjectId: IDS.indexObject, snapshotId: IDS.snapshot,
        indexSha256: index.sha256, indexByteLength: index.byteLength,
        openingDirectory: null,
      }));
      return index;
    },
    getSnapshot: () => snapshot,
    getPointer: () => pointer,
    publicObjects,
    publicReads,
    getOpeningDirectoryObject: () => openingDirectoryObject,
    createIfAbsent,
    preparedIdempotencyKeys,
    eligibilityTransactions,
    failEligibilityAt: (check: number) => { failEligibilityAt = check; },
    getEligibilityCheckCount: () => eligibilityCheckCount,
    corruptFrozenReleaseSummary: () => {
      if (request?.source.kind !== 'release_published') throw new Error('missing release request');
      const sourceEnvelope = structuredClone(request.sourceEnvelope) as { data: { release: { summary: string }; targetPackage: { releases: { summary: string }[] } } };
      sourceEnvelope.data.release.summary = 'Changed frozen release';
      sourceEnvelope.data.targetPackage.releases[0].summary = 'Changed frozen release';
      request = { ...request, sourceEnvelope, sourceHash: sha256Canonical(sourceEnvelope), source: registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data };
    },
    markRequestFailed: () => {
      if (request === null) throw new Error('missing request');
      request = { ...request, status: 'failed' };
    },
  };
}

async function prepareAndPublish(harness: ReturnType<typeof createHarness>) {
  const { registryRequestId } = await harness.service.prepareRegistryPublication({ fence: harness.fence });
  return harness.service.publishRequest(registryRequestId);
}

describe('Workshop Registry publication orchestration', () => {
  it.each([1, 2, 3])('finishes queued V%s release facts after the author changes avatar', async version => {
    const harness = createHarness();
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });
    if (version === 1) harness.restoreV1RequestSource();
    if (version === 2) harness.restoreV2RequestSource();
    const frozen = harness.getRequest()!;
    harness.advanceAvatar();
    await expect(harness.service.publishRequest(prepared.registryRequestId))
      .resolves.toMatchObject({ status: 'succeeded' });
    expect(harness.getRequest()).toMatchObject({ status: 'succeeded', sourceHash: frozen.sourceHash, sourceEnvelope: frozen.sourceEnvelope });
  });

  it('finishes a V1 building snapshot without replacing its frozen plan or object', async () => {
    const harness = createHarness();
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });
    harness.restoreV1RequestSource();
    const index = await harness.restoreV1IndexPlan();
    const frozenRequest = harness.getRequest()!;
    const frozenSnapshot = harness.getSnapshot()!;

    await expect(harness.service.publishRequest(prepared.registryRequestId))
      .resolves.toMatchObject({ status: 'succeeded' });

    expect(harness.getRequest()).toMatchObject({
      requestId: frozenRequest.requestId, status: 'succeeded',
      sourceEnvelope: frozenRequest.sourceEnvelope, sourceHash: frozenRequest.sourceHash,
    });
    expect(harness.getSnapshot()).toMatchObject({
      snapshotId: frozenSnapshot.snapshotId, indexObjectId: frozenSnapshot.indexObjectId,
      indexSha256: index.sha256, indexByteLength: index.byteLength,
      sourceHash: frozenRequest.sourceHash, openingDirectoryObjectId: null, status: 'published',
    });
    expect(harness.publicObjects.get(frozenSnapshot.indexPathname)?.bytes).toEqual(index.bytes);
    expect(harness.getOpeningDirectoryObject()).toBeNull();
  });

  it('seals a verified directory before publishing the Index and current pointer', async () => {
    const harness = createHarness();
    await prepareAndPublish(harness);
    const objects = [...harness.publicObjects.entries()];
    const directoryPosition = objects.findIndex(([pathname]) => pathname.includes('/opening-directories/'));
    const indexPosition = objects.findIndex(([pathname]) => pathname.includes('/indexes/'));
    expect(directoryPosition).toBeGreaterThanOrEqual(0);
    expect(indexPosition).toBeGreaterThan(directoryPosition);
    const [directoryPath, directory] = objects[directoryPosition];
    const index = JSON.parse(new TextDecoder().decode(objects[indexPosition][1].bytes));
    expect(index.schemaVersion).toBe(4);
    expect(index.openingDirectory).toEqual({sha256: createHash('sha256').update(directory.bytes).digest('hex'), byteLength: directory.bytes.byteLength});
    expect(directoryPath).toBe(`workshop-static/registry/v1/opening-directories/${index.openingDirectory.sha256}.json`);
    expect(harness.getOpeningDirectoryObject()?.status).toBe('verified');
    expect(harness.getSnapshot()?.openingDirectoryObjectId).toBe(harness.getOpeningDirectoryObject()?.objectId);
    expect(harness.getPointer()).not.toBeNull();
  });

  it('does not write an Index or move current after directory readback corruption', async () => {
    const harness = createHarness({corruptOpeningDirectoryReadback: true});
    await expect(prepareAndPublish(harness)).resolves.toMatchObject({ status: 'failed', failure: { code: 'REGISTRY_OBJECT_VERIFICATION_FAILED' } });
    expect([...harness.publicObjects.keys()].some(pathname => pathname.includes('/indexes/'))).toBe(false);
    expect(harness.getSnapshot()?.status).toBe('failed');
    expect(harness.getPointer()).toBeNull();
  });

  it('keeps an interrupted directory readback retryable and publishes on the identical retry', async () => {
    const harness = createHarness({ interruptFirstOpeningDirectoryReadback: true });
    const { registryRequestId } = await harness.service.prepareRegistryPublication({ fence: harness.fence });

    const interrupted = await harness.service.publishRequest(registryRequestId).then(
      () => { throw new Error('Expected the interrupted readback to fail the step'); },
      (error: unknown) => error,
    );
    expect(harness.service.classifyFailure('publish', interrupted).failure).toMatchObject({ retryable: true });
    expect(harness.getRequest()?.status).not.toBe('failed');
    await expect(harness.service.publishRequest(registryRequestId)).resolves.toMatchObject({ status: 'succeeded' });
  });

  it('replays the exact prepared request after a committed response is lost', async () => {
    const harness = createHarness({ loseFirstPrepareResponse: true });

    await expect(harness.service.prepareRegistryPublication({ fence: harness.fence }))
      .rejects.toThrow('prepare response lost after commit');
    const replay = await harness.service.prepareRegistryPublication({ fence: harness.fence });

    expect(replay).toEqual({ registryRequestId: IDS.request });
    expect(harness.getRequest()?.requestId).toBe(IDS.request);
  });

  it('freezes multi-version request bytes from the locked publisher state and replays them', async () => {
    const readReleaseHistory = vi.fn((): RegistryReleasePackageProjectionRead['releases'] => [{
      version: '0.9.0', availability: 'yanked', contentVersion: 1, displayName: 'Earlier release',
      summary: 'Earlier version', tags: [], publishedAt: '2026-07-01T00:00:00.000Z',
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' }, conflicts: {}, thumbnail: null,
      counts: { dependencies: 1, conflicts: 0, characterEntries: 0, worldbookEntries: 0, regexEntries: 1,
        scriptEntries: 0, styles: 0, assets: 0, openingPresets: 0 },
      artifact: { sha256: 'b'.repeat(64), byteLength: 512, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
      releaseDocument: { pathname: `packages/${IDS.packageRecord}/releases/0.9.0/release-document.json`,
        sha256: 'c'.repeat(64), byteLength: 128, mediaType: 'application/json' },
    }]);
    const harness = createHarness({ readReleaseHistory, onArtifactRead: () => harness.advanceAvatar() });
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });
    const frozen = harness.getRequest()!;
    expect(frozen.source).toMatchObject({
      targetPackage: { releases: [{ version: '1.0.0' }, { version: '0.9.0' }] },
      publisherAuthority: { publisher: { publicProjectionRevision: 1 } },
    });
    // Digest of the canonical request bytes from the original two-pass preparation.
    expect(frozen.sourceHash).toBe('f2589f6312bf1b27faa068f9838bc3b7268e61b36f01b67089d8a129d09943a9');
    harness.advanceAvatar();
    await expect(harness.service.prepareRegistryPublication({ fence: harness.fence })).resolves.toEqual(prepared);
    expect(harness.getRequest()?.sourceHash).toBe(frozen.sourceHash);
    expect(readReleaseHistory).toHaveBeenCalledOnce();
  });

  it('linearizes the final eligibility check with sealing the snapshot ready', async () => {
    const blocked = createHarness();
    const prepared = await blocked.service.prepareRegistryPublication({
      fence: blocked.fence,
    });
    blocked.failEligibilityAt(blocked.getEligibilityCheckCount() + 2);

    await expect(blocked.service.publishRequest(prepared.registryRequestId)).resolves.toMatchObject({
      status: 'failed', failure: { code: 'REGISTRY_PUBLICATION_STATE_INVALID' },
    });
    expect(blocked.getSnapshot()?.status).toBe('failed');
    expect(blocked.readyTransactions).toEqual([]);

    const allowed = createHarness();
    await prepareAndPublish(allowed);
    expect(allowed.eligibilityTransactions.at(-1)).toBe(allowed.readyTransactions.at(-1));
  });

  it('rejects changed frozen content after upload before sealing or moving the pointer', async () => {
    const harness = createHarness({ changeSourceDuringUpload: true });
    await expect(prepareAndPublish(harness)).resolves.toMatchObject({ status: 'failed', failure: { code: 'REGISTRY_RELEASE_SOURCE_DIVERGED' } });
    expect(harness.getSnapshot()?.status).toBe('failed');
    expect(harness.getPointer()).toBeNull();
    expect(harness.readyTransactions).toEqual([]);
  });

  it.each([1, 2] as const)('rejects changed frozen V%s release facts in the Queue', async (version) => {
    const harness = createHarness();
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });
    if (version === 1) harness.restoreV1RequestSource();
    if (version === 2) harness.restoreV2RequestSource();
    harness.corruptFrozenReleaseSummary();

    await expect(harness.service.publishRequest(prepared.registryRequestId)).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'REGISTRY_RELEASE_SOURCE_DIVERGED', retryable: false },
    });
    expect(harness.getPointer()).toBeNull();
    expect(harness.mutations).toEqual([
      { name: 'registry.record_failure', transactionId: expect.any(Number) },
      { name: 'core.record_failure', transactionId: harness.mutations[0]?.transactionId },
    ]);
  });

  it('creates a new manual-retry request only after the predecessor is terminal', async () => {
    const harness = createHarness();
    const first = await harness.service.prepareRegistryPublication({
      fence: harness.fence,
    });
    await expect(harness.service.prepareRegistryPublication({
      fence: harness.retryFence,
    })).rejects.toMatchObject({ code: 'REGISTRY_RELEASE_REQUEST_INVALID' });
    harness.markRequestFailed();

    const retry = await harness.service.prepareRegistryPublication({
      fence: harness.retryFence,
    });

    expect(retry.registryRequestId).not.toBe(first.registryRequestId);
    expect(harness.getRequest()).toMatchObject({
      requestId: retry.registryRequestId,
      status: 'pending',
    });
    expect(harness.preparedIdempotencyKeys).toHaveLength(2);
  });

  it('publishes the first release from an empty bootstrap and commits all ledgers', async () => {
    const harness = createHarness();

    const published = await prepareAndPublish(harness);

    expect(published).toMatchObject({ status: 'succeeded', kind: 'release_published', recovery: 'committed' });
    expect(harness.getRequest()).toMatchObject({
      status: 'succeeded',
      source: {
        kind: 'release_published',
        targetPackage: {
          packageId,
          type: 'mod',
          availability: 'available',
          publisher: {
            publisherId,
            currentDisplayName: 'Fixture publisher',
            currentAvatarUrl: null,
          },
          releases: [{ version: '1.0.0', availability: 'available' }],
        },
        publisherAuthority: {
          type: 'mod',
          publisher: {
            publisherId,
            publicProjectionRevision: 0,
            publicProjectionChangedAt: NOW,
          },
        },
      },
    });
    expect(harness.getSnapshot()?.status).toBe('published');
    expect(harness.getPointer()).not.toBeNull();
    expect(harness.deferredCleanupOutboxIds).toEqual([IDS.cleanupOutbox]);
  });

  it.each([[0], [1]])('publishes a release with %i incoming presets without rereading unchanged opening packages', async (presets) => {
    const catalog = await createOpeningCatalog({
      packages: 3,
      readmeBytes: 4_096,
      cardManifests: await Promise.all([loadPublishedCardManifest('5.1.0'), loadPublishedCardManifest('5.2.0')]),
    });
    const harness = createHarness({ previousOpeningCatalog: catalog, incomingOpeningPreset: presets === 1 });

    await expect(prepareAndPublish(harness)).resolves.toMatchObject({ status: 'succeeded', kind: 'release_published' });

    expect(harness.publicReads.filter((pathname) => catalog.documents.has(pathname))).toEqual([]);
    const published = await verifyRegistryIndexCanonicalBytes(
      harness.publicObjects.get(harness.getSnapshot()!.indexPathname)!.bytes,
    );
    const oracle = await composeRegistryOpeningDirectory({
      index: published.current,
      readReleaseDocument: async (pathname) => harness.publicObjects.get(pathname)!.bytes,
    });
    expect(published.current.openingDirectory?.sha256).toBe(oracle.identity.sha256);
    expect(oracle.wire.data.sources).toHaveLength(3 + presets);
  });

  it('recovers from a current-pointer timeout by reading back the exact target', async () => {
    const harness = createHarness({ pointerMode: 'lost-response' });

    const published = await prepareAndPublish(harness);

    expect(published).toMatchObject({ status: 'succeeded', kind: 'release_published', recovery: 'recovered' });
    expect(harness.getRequest()?.status).toBe('succeeded');
  });

  it('reconciles the release and Registry together after R2 committed before PostgreSQL', async () => {
    const harness = createHarness({ failFirstFinalization: true });
    const { registryRequestId } = await harness.service.prepareRegistryPublication({ fence: harness.fence });
    await expect(harness.service.publishRequest(registryRequestId)).rejects.toThrow('DB commit interrupted after pointer CAS');
    expect(harness.getSnapshot()?.status).toBe('ready');
    expect(harness.getPointer()).not.toBeNull();

    await expect(harness.service.recoverReadySnapshot()).resolves.toMatchObject({
      status: 'succeeded', kind: 'release_published', requestId: registryRequestId, recovery: 'recovered',
    });
    expect(harness.mutations).toEqual([
      { name: 'core.finalize', transactionId: expect.any(Number) },
      { name: 'registry.finalize', transactionId: harness.mutations[0]?.transactionId },
    ]);
    expect(harness.getSnapshot()?.status).toBe('published');
    await expect(harness.service.publishRequest(registryRequestId)).resolves.toEqual({
      status: 'unchanged', refreshRequestId: registryRequestId,
    });
    expect(harness.createIfAbsent).toHaveBeenCalledOnce();
  });

  it('keeps the request retryable when CAS readback still shows the previous pointer', async () => {
    const harness = createHarness({ pointerMode: 'previous-conflict' });
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });

    const failure = await harness.service.publishRequest(prepared.registryRequestId)
      .catch((error: unknown) => error);

    expect(harness.service.classifyFailure('publish_registry_snapshot', failure).failure)
      .toMatchObject({ code: 'REGISTRY_CURRENT_POINTER_CONFLICT', retryable: true });
    expect(harness.getRequest()?.status).toBe('running');
    expect(harness.mutations).toEqual([]);
  });

  it('fails closed when CAS readback is neither the previous nor target pointer', async () => {
    const harness = createHarness({ pointerMode: 'unknown-conflict' });
    const prepared = await harness.service.prepareRegistryPublication({ fence: harness.fence });

    const failure = await harness.service.publishRequest(prepared.registryRequestId)
      .catch((error: unknown) => error);

    expect(harness.service.classifyFailure('publish_registry_snapshot', failure).failure)
      .toMatchObject({ code: 'REGISTRY_CURRENT_POINTER_UNCERTAIN', retryable: true });
    expect(harness.getRequest()?.status).toBe('running');
    expect(harness.mutations).toEqual([]);
  });

});
