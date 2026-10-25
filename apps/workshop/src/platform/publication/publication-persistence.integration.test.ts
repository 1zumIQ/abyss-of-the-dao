import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';

import { createHash, generateKeyPairSync } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';
import sharp from 'sharp';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/pglite';
import { eq, sql } from 'drizzle-orm';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV2,
} from '@daoyuan/domain/mod-content';
import { createEd25519DymodManifestSigner, createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import {
  createDrizzleWorkshopImagePreviewPersistence,
} from '@daoyuan/editor/authoring/server/drizzle-image-preview-persistence';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  publicationAttemptLeaseExpiredFailureV1,
  frozenPublicationPlanDataSchemaV1,
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationBuildPlanCodec,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  privateStoreIdentityForEnvironment,
  type PublicationObjectDescriptor,
} from '@daoyuan/publication/domain';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain';
import {
  createDrizzleRegistryPublicationPersistence,
  registryPublicationFailureCodec,
} from '@daoyuan/registry/server';
import {
  trustedCatalogSnapshotDataSchemaV1,
} from '@daoyuan/domain/resolution';
import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import {
  createDrizzleWorkshopReviewAssetPersistence,
} from '@daoyuan/review/server/drizzle-asset-persistence';
import {
  createDrizzleWorkshopReviewReadPersistence,
} from '@daoyuan/review/server/drizzle-read-persistence';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
  submissionContentEnvelopeSchemaV1,
} from '@daoyuan/domain/submission/content';
import {
  validationExecutionReportCodec,
} from '@daoyuan/validation/domain';
import {
  validationSnapshotCodec,
  validationSnapshotDataSchemaV2,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  buildPrivateImageBlobPathname,
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import {
  completeCleanupItemRowsRead,
  inLoggedTransaction,
  inRowCountedTransaction,
  type QueryLogEntry,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import { deleteWorkshopUnpublishedPackage } from '@daoyuan/editor/authoring/server/package-mutations';
import { createWorkshopWorkflowDispatchService, type WorkshopWorkflowDispatchService, type WorkshopWorkflowDispatchWork } from '@daoyuan/workflow-dispatch/server';
import { createDrizzleWorkshopWorkflowDispatchPersistence } from '@/platform/workflow-dispatch/persistence';

import {
  classifyPublicationFailure,
  createDrizzleWorkshopPublicationCleanupPersistence,
  createDrizzleWorkshopPublicationPersistence,
  createWorkshopPublicationStepService,
  decodePersistedPublicationBuild,
  projectPackageRelease,
  PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
  publicationCanonicalIdentity,
  type SealPublicationBuildRecord,
  verifyNormalizedPublicationImage,
} from '@daoyuan/publication/server';
import {
  projectWorkshopPublicationError,
  unwrapPublicationPersistenceResult,
} from '@daoyuan/publication/server/publication-error';
import { createPublicationAdministrationReads } from '@daoyuan/publication/server/administration-read';
import {
  registerWorkshopPublicationManualRetry,
  retryWorkshopPublication,
} from '@daoyuan/publication/server/manual-retry';
import {
  claimExpiredPublicationWorkflow,
  readExpiredPublicationWorkflowHead,
} from '@daoyuan/publication/server/expired-workflow-recovery';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import * as databaseSchema from '@daoyuan/database/workshop/schema';

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38101',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38102',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38103',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac38104',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac38105',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38106',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac38107',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac38108',
  decisionAudit: '019b1022-8a8e-7a86-96e8-3d458ac38109',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac3810a',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3810b',
  retryAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3810c',
  supersedingAttempt: '019b1022-8a8e-7a86-96e8-3d458ac38115',
  plannedRelease: '019b1022-8a8e-7a86-96e8-3d458ac3810d',
  entry: '019b1022-8a8e-7a86-96e8-3d458ac3810e',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3810f',
  build: '019b1022-8a8e-7a86-96e8-3d458ac38110',
  asset: '019b1022-8a8e-7a86-96e8-3d458ac38111',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac38112',
  sourceUploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac38113',
  assetObject: '019b1022-8a8e-7a86-96e8-3d458ac38114',
  sourceUploadRequest: '019b1022-8a8e-7a86-96e8-3d458ac38116',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const relationTargetPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac38138';
const relationTargetPackageId = `mod:${publisherId}.frost`;
const entryId = `entry_${ids.entry}`;
const signingKeyId = 'publication-integration-key-v1';
const publicOrigin = 'https://workshop-preview.public.blob.example.test';
const rulesetVersion = 'publication-integration-v1';

function publicationFixtureUuid(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

function nextMillisecond(value: Date | string): Date {
  const timestamp = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(timestamp)) throw new TypeError('Expected a valid fixture timestamp');
  return new Date(timestamp + 1);
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function canonicalBytes(value: unknown): number {
  return Buffer.byteLength(requireCanonicalJson(value), 'utf8');
}

function worldbook() {
  return {
    ...createDymodTestWorldbook(),
    comment: 'Snow',
  };
}

const draft = authoringDraftDataSchemaV2.parse({
  openingPresets: {},
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A publication integration fixture.',
  tags: ['story'],
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  entries: {
    [entryId]: {
      type: 'worldbook',
      content: { displayName: 'Snow', worldbook: worldbook(), images: [] },
    },
  },
  ordering: { openingPresetOrder: [], worldbookOrder: [entryId], regexOrder: [], styleOrder: [] },
  readme: null,
  styles: {},
  assets: {},
});
const draftEnvelope = authoringDraftCodec.encode(draft);

function catalog(cardManifestHash: string) {
  return trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

const validationCatalog = catalog(`sha256:${'a'.repeat(64)}`);
const approvalCatalog = catalog(`sha256:${'b'.repeat(64)}`);
const validationCatalogEnvelope = {
  schemaVersion: 1 as const,
  data: validationCatalog,
};
const normalizedApprovalCatalogEnvelope = {
  schemaVersion: 1 as const,
  data: approvalCatalog,
};
const approvalCatalogEnvelope = {
  ...normalizedApprovalCatalogEnvelope,
  additiveRoot: 'preserved-catalog-root',
  data: {
    ...normalizedApprovalCatalogEnvelope.data,
    additiveData: { capability: 'future-catalog-reader' },
  },
};
const snapshotData = validationSnapshotDataSchemaV2.parse({
  packageRecordId: ids.packageRecord,
  packageId,
  packageType: 'mod',
  workItemId: ids.workItem,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: canonicalHash(draftEnvelope),
  baseRelease: null,
  draft: draftEnvelope,
  assetSources: {},
  catalogHash: canonicalHash(validationCatalogEnvelope),
  trustedCatalog: validationCatalogEnvelope,
});
const snapshotEnvelope = validationSnapshotCodec.encode(snapshotData);
const snapshotHash = canonicalHash(snapshotEnvelope);
const reportEnvelope = validationExecutionReportCodec.encode({
  validationRunId: ids.validationRun,
  snapshotId: ids.snapshot,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: snapshotData.sourceDraftHash,
  snapshotHash,
  catalogHash: snapshotData.catalogHash,
  rulesetVersion,
  status: 'completed',
  findings: [],
  summary: {
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    gate: 'passed',
  },
});
const reportHash = canonicalHash(reportEnvelope);
const projectedContent = projectValidationSnapshotToSubmissionContent(snapshotData);
if (!projectedContent.success) throw new TypeError('Publication fixture content is invalid');
const normalizedSubmissionEnvelope = submissionContentCodec.encode(projectedContent.data);
const submissionEnvelope = {
  ...normalizedSubmissionEnvelope,
  additiveRoot: 'preserved-content-root',
  data: {
    ...normalizedSubmissionEnvelope.data,
    additiveData: { capability: 'future-content-reader' },
  },
};
const contentHash = canonicalHash(submissionEnvelope);
const sourceLineage = {
  releasePublicationId: ids.publication,
  approvalDecisionId: ids.decision,
  submissionId: ids.submission,
  packageRecordId: ids.packageRecord,
  workItemId: ids.workItem,
  snapshotId: ids.snapshot,
  snapshotHash,
  validationRunId: ids.validationRun,
  rulesetVersion,
  reportHash,
  contentHash,
  packageId,
  version: draft.version,
  baseReleaseId: null,
} as const;
const buildPlan = frozenPublicationPlanDataSchemaV1.parse({
  configuration: 'configured',
  plannedReleaseId: ids.plannedRelease,
  sourceLineage,
  environment: 'preview',
  trustDomain: 'preview',
  keyId: signingKeyId,
  buildProfile: PUBLICATION_BUILD_PROFILE_V1,
  publicStoreIdentity: 'workshop-preview-blob-public',
  publicOrigin,
  approvalCatalog: approvalCatalogEnvelope,
  approvalCatalogHash: canonicalHash(approvalCatalogEnvelope),
  frozenAt: '2026-07-19T00:00:00.000Z',
});
const normalizedBuildPlanEnvelope = publicationBuildPlanCodec.encode(buildPlan);
const buildPlanEnvelope = {
  ...normalizedBuildPlanEnvelope,
  additiveRoot: 'preserved-plan-root',
  data: {
    ...normalizedBuildPlanEnvelope.data,
    approvalCatalog: approvalCatalogEnvelope,
    additiveData: { capability: 'future-plan-reader' },
  },
};
const buildPlanHash = canonicalHash(buildPlanEnvelope);
const decisionEnvelope = reviewDecisionDetailsCodec.encode({
  outcome: 'approved',
  note: 'Publication integration approval.',
});

async function publicationAssetFacts() {
  const assetId = `asset_${ids.asset}`;
  const sourceBytes = await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r: 90, g: 140, b: 210, alpha: 1 },
    },
  }).webp({ lossless: true }).toBuffer();
  const blurBytes = await sharp(sourceBytes).resize({
    width: 10,
    height: 10,
    fit: 'inside',
    withoutEnlargement: true,
  }).webp({ quality: 70 }).toBuffer();
  const sha256 = createHash('sha256').update(sourceBytes).digest('hex');
  const blobId = `sha256:${sha256}`;
  const metadata = {
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId,
    sha256,
    mimeType: 'image/webp' as const,
    width: 64,
    height: 64,
    byteLength: sourceBytes.byteLength,
    blurDataURL: `data:image/webp;base64,${blurBytes.toString('base64')}`,
  };
  const frozenMetadata = {
    normalizerVersion: metadata.normalizerVersion,
    blobId: metadata.blobId,
    sha256: metadata.sha256,
    mimeType: metadata.mimeType,
    width: metadata.width,
    height: metadata.height,
    byteLength: metadata.byteLength,
    blurDataURL: metadata.blurDataURL,
  };
  const assetDraft = authoringDraftDataSchemaV2.parse({
    ...draft,
    readme: '![Snow](./assets/snow.webp)',
    assets: {
      [assetId]: {
        label: 'Snow asset',
        path: 'assets/snow.webp',
        blobId,
        source: {
          kind: 'draft_private',
          privateObjectId: ids.privateObject,
          blobId,
        },
      },
    },
  });
  const assetDraftEnvelope = authoringDraftCodec.encode(assetDraft);
  const assetSnapshotData = validationSnapshotDataSchemaV2.parse({
    ...snapshotData,
    sourceDraftHash: canonicalHash(assetDraftEnvelope),
    draft: assetDraftEnvelope,
    assetSources: {
      [assetId]: {
        kind: 'draft_private',
        environment: 'preview',
        privateObjectId: ids.privateObject,
        ...frozenMetadata,
      },
    },
  });
  const assetSnapshotEnvelope = validationSnapshotCodec.encode(assetSnapshotData);
  const assetSnapshotHash = canonicalHash(assetSnapshotEnvelope);
  const assetReportEnvelope = validationExecutionReportCodec.encode({
    ...reportEnvelope.data,
    sourceDraftHash: assetSnapshotData.sourceDraftHash,
    snapshotHash: assetSnapshotHash,
  });
  const assetReportHash = canonicalHash(assetReportEnvelope);
  const projected = projectValidationSnapshotToSubmissionContent(assetSnapshotData);
  if (!projected.success) throw new TypeError('Publication asset fixture is invalid');
  const assetSubmissionEnvelope = submissionContentCodec.encode(projected.data);
  const assetContentHash = canonicalHash(assetSubmissionEnvelope);
  const assetBuildPlan = frozenPublicationPlanDataSchemaV1.parse({
    ...buildPlan,
    sourceLineage: {
      ...sourceLineage,
      snapshotHash: assetSnapshotHash,
      reportHash: assetReportHash,
      contentHash: assetContentHash,
    },
  });
  const normalizedAssetBuildPlanEnvelope = publicationBuildPlanCodec.encode(assetBuildPlan);
  const assetBuildPlanEnvelope = {
    ...normalizedAssetBuildPlanEnvelope,
    additiveRoot: 'preserved-plan-root',
    data: {
      ...normalizedAssetBuildPlanEnvelope.data,
      approvalCatalog: approvalCatalogEnvelope,
      additiveData: { capability: 'future-plan-reader' },
    },
  };
  return Object.freeze({
    assetId,
    sourceBytes,
    metadata: Object.freeze(metadata),
    sourcePathname: buildPrivateImageBlobPathname({
      packageRecordId: ids.packageRecord,
      draftId: ids.draft,
      privateObjectId: ids.privateObject,
      sha256,
    }),
    draftEnvelope: assetDraftEnvelope,
    sourceDraftHash: assetSnapshotData.sourceDraftHash,
    snapshotEnvelope: assetSnapshotEnvelope,
    snapshotHash: assetSnapshotHash,
    reportEnvelope: assetReportEnvelope,
    reportHash: assetReportHash,
    submissionEnvelope: assetSubmissionEnvelope,
    contentHash: assetContentHash,
    buildPlanEnvelope: assetBuildPlanEnvelope,
    buildPlanHash: canonicalHash(assetBuildPlanEnvelope),
  });
}

function packageRelationPublicationFacts() {
  const relationDraft = authoringDraftDataSchemaV2.parse({
    ...draft,
    dependencies: { [relationTargetPackageId]: '^1.0.0' },
  });
  const relationDraftEnvelope = authoringDraftCodec.encode(relationDraft);
  const withTarget = (cardManifestHash: string) => (
    trustedCatalogSnapshotDataSchemaV1.parse({
      ...catalog(cardManifestHash),
      packages: [{
        availability: 'available',
        id: relationTargetPackageId,
        type: 'mod',
        releases: [{
          availability: 'available',
          version: '1.0.0',
          artifactSha256: '7'.repeat(64),
          blobIds: [],
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
          entries: [],
        }],
      }],
    })
  );
  const relationValidationCatalogEnvelope = {
    schemaVersion: 1 as const,
    data: withTarget(`sha256:${'c'.repeat(64)}`),
  };
  const relationApprovalCatalogEnvelope = {
    schemaVersion: 1 as const,
    data: withTarget(`sha256:${'d'.repeat(64)}`),
  };
  const relationSnapshotData = validationSnapshotDataSchemaV2.parse({
    ...snapshotData,
    sourceDraftHash: canonicalHash(relationDraftEnvelope),
    draft: relationDraftEnvelope,
    catalogHash: canonicalHash(relationValidationCatalogEnvelope),
    trustedCatalog: relationValidationCatalogEnvelope,
  });
  const relationSnapshotEnvelope = validationSnapshotCodec.encode(relationSnapshotData);
  const relationSnapshotHash = canonicalHash(relationSnapshotEnvelope);
  const projected = projectValidationSnapshotToSubmissionContent(relationSnapshotData);
  if (!projected.success) {
    throw new TypeError('Package relation publication content is invalid');
  }
  const relationSubmissionEnvelope = submissionContentCodec.encode(projected.data);
  const relationContentHash = canonicalHash(relationSubmissionEnvelope);
  const relationSourceLineage = {
    ...sourceLineage,
    snapshotHash: relationSnapshotHash,
    contentHash: relationContentHash,
  };
  const relationBuildPlan = frozenPublicationPlanDataSchemaV1.parse({
    ...buildPlan,
    sourceLineage: relationSourceLineage,
    approvalCatalog: relationApprovalCatalogEnvelope,
    approvalCatalogHash: canonicalHash(relationApprovalCatalogEnvelope),
  });
  const relationBuildPlanEnvelope = publicationBuildPlanCodec.encode(relationBuildPlan);

  return Object.freeze({
    snapshotEnvelope: relationSnapshotEnvelope,
    snapshotHash: relationSnapshotHash,
    sourceDraftHash: relationSnapshotData.sourceDraftHash,
    submissionEnvelope: relationSubmissionEnvelope,
    contentHash: relationContentHash,
    buildPlanEnvelope: relationBuildPlanEnvelope,
    buildPlanHash: canonicalHash(relationBuildPlanEnvelope),
  });
}

type PublicStoredObject = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata<'public'>;
}>;

type PrivateStoredObject = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata<'private'>;
}>;

function stream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(bytes));
      controller.close();
    },
  });
}

function bodyBytes(input: PutWorkshopBlobInput['body']): Buffer {
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  if (Buffer.isBuffer(input)) return Buffer.from(input);
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  throw new TypeError('Unexpected publication test Blob body');
}

function createBlobPlatform(
  privateSource?: Readonly<{
    pathname: string;
    bytes: Buffer;
  }>,
  onPrivatePut?: () => void,
): WorkshopBlobPlatformPort {
  const publicObjects = new Map<string, PublicStoredObject>();
  const privateObjects = new Map<string, PrivateStoredObject>();
  if (privateSource) {
    const url = `https://private.example/${privateSource.pathname}`;
    privateObjects.set(privateSource.pathname, Object.freeze({
      bytes: privateSource.bytes,
      metadata: Object.freeze({
        pathname: privateSource.pathname,
        url,
        contentType: 'image/webp',
        contentDisposition: 'attachment',
        cacheControl: 'private, max-age=3600',
        etag: 'publication-asset-source-etag',
        size: privateSource.bytes.byteLength,
        uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
      }),
    }));
  }
  const publicStore: WorkshopBlobStorePort<'public'> = Object.freeze({
    access: 'public',
    async get(pathname) {
      const object = publicObjects.get(pathname);
      return object ? { stream: stream(object.bytes), metadata: object.metadata } : null;
    },
    async head(pathname) {
      return publicObjects.get(pathname)?.metadata ?? null;
    },
    async put(input) {
      const bytes = bodyBytes(input.body);
      const url = `${publicOrigin}/${input.pathname}`;
      const metadata = Object.freeze({
        pathname: input.pathname,
        url,
        downloadUrl: getDownloadUrl(url),
        contentType: input.contentType,
        contentDisposition: 'attachment',
        cacheControl: `public, max-age=${input.cacheControlMaxAge}`,
        etag: `etag-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`,
        size: bytes.byteLength,
        uploadedAt: new Date(),
      }) satisfies WorkshopBlobMetadata<'public'>;
      publicObjects.set(input.pathname, Object.freeze({ bytes, metadata }));
      return Object.freeze({
        pathname: input.pathname,
        url,
        downloadUrl: metadata.downloadUrl,
        contentType: input.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      });
    },
    async delete(pathname, options) {
      const current = publicObjects.get(pathname);
      if (current && options?.ifMatch === current.metadata.etag) {
        publicObjects.delete(pathname);
      }
    },
  });
  const privateStore: WorkshopBlobStorePort<'private'> = Object.freeze({
    access: 'private',
    async get(pathname) {
      const object = privateObjects.get(pathname);
      return object ? { stream: stream(object.bytes), metadata: object.metadata } : null;
    },
    async head(pathname) {
      return privateObjects.get(pathname)?.metadata ?? null;
    },
    async put(input) {
      onPrivatePut?.();
      const bytes = bodyBytes(input.body);
      const url = `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${input.pathname}`;
      const metadata = Object.freeze({
        pathname: input.pathname,
        url,
        contentType: input.contentType,
        contentDisposition: 'attachment',
        cacheControl: `private, max-age=${input.cacheControlMaxAge}`,
        etag: `etag-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`,
        size: bytes.byteLength,
        uploadedAt: new Date(),
      }) satisfies WorkshopBlobMetadata<'private'>;
      privateObjects.set(input.pathname, Object.freeze({ bytes, metadata }));
      return Object.freeze({
        pathname: input.pathname,
        url,
        contentType: input.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      });
    },
    async delete(pathname, options) {
      const current = privateObjects.get(pathname);
      if (current && options?.ifMatch === current.metadata.etag) {
        privateObjects.delete(pathname);
      }
    },
  });
  return Object.freeze({
    environment: 'preview',
    publicStore,
    privateStore,
  });
}

let testDatabase: WorkshopPGliteTestDatabase;

const dispatchRuntime = vi.hoisted(() => ({
  current: undefined as WorkshopWorkflowDispatchService | undefined,
}));
vi.mock('@/platform/workflow-dispatch/runtime', () => ({
  getWorkshopWorkflowDispatchService: () => {
    if (!dispatchRuntime.current) throw new Error('Workflow dispatch is not configured');
    return dispatchRuntime.current;
  },
}));

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function seedApprovedPublication(): Promise<void> {
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name,
        public_projection_changed_at, identity_snapshot_observed_at,
        created_at, updated_at
      ) values (
        $1, $2, $3, 'publisher', 'Publisher', 'Publisher',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'
      )
    `, [ids.profile, `dsk_v1_${'d'.repeat(64)}`, publisherId]);
    await database.query(`
      insert into workshop_profile_usage (profile_id, unpublished_content_bytes)
      values ($1, $2)
    `, [ids.profile, canonicalBytes(submissionEnvelope)]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'mod', 'snow', $2, $3, $2)
    `, [ids.packageRecord, ids.profile, publisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values ($1, $2, 'approved', $3)
    `, [ids.workItem, ids.packageRecord, ids.profile]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        base_content_hash, base_payload_bytes, created_by_profile_id,
        updated_by_profile_id, frozen_at
      ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6, statement_timestamp())
    `, [
      ids.draft,
      ids.workItem,
      JSON.stringify(draftEnvelope),
      canonicalHash(draftEnvelope),
      canonicalBytes(draftEnvelope),
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_package_entry_identities (entry_id, package_record_id)
      values ($1, $2)
    `, [ids.entry, ids.packageRecord]);
    await database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 0, $5, $6, $7::jsonb, $8, $9)
    `, [
      ids.snapshot,
      ids.packageRecord,
      ids.workItem,
      ids.draft,
      snapshotData.sourceDraftHash,
      snapshotHash,
      JSON.stringify(snapshotEnvelope),
      canonicalBytes(snapshotEnvelope),
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version, status,
        workflow_run_id, dispatch_acknowledged_at,
        claim_token, claim_generation, attempt_count, claim_acquired_at,
        report_envelope, report_hash, error_count, warning_count, info_count,
        submission_candidate_envelope, submission_content_hash,
        submission_payload_bytes, created_by_profile_id, started_at, completed_at
      ) values (
        $1, $2, $3, 'completed', 'publication-fixture', statement_timestamp(),
        $4, 1, 1, statement_timestamp(), $5::jsonb, $6, 0, 0, 0,
        $7::jsonb, $8, $9, $10, statement_timestamp(), statement_timestamp()
      )
    `, [
      ids.validationRun,
      ids.snapshot,
      rulesetVersion,
      ids.initialAttempt,
      JSON.stringify(reportEnvelope),
      reportHash,
      JSON.stringify(submissionEnvelope),
      contentHash,
      canonicalBytes(submissionEnvelope),
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9
      )
    `, [
      ids.submission,
      ids.packageRecord,
      packageId,
      ids.workItem,
      ids.validationRun,
      contentHash,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          packageId: submissionEnvelope.data.package.id,
          packageType: submissionEnvelope.data.package.type,
          version: submissionEnvelope.data.package.version,
          displayName: submissionEnvelope.data.package.displayName,
        },
      }),
      draft.version,
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values ($1, $2, $3, $4)
    `, [
      ids.packageRecord,
      ids.workItem,
      ids.profile,
      canonicalBytes(submissionEnvelope),
    ]);
    await database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, actor_profile_id,
        details_envelope
      ) values (
        $1, $2, 'submission_review_approved', $3, $4::jsonb
      )
    `, [
      ids.decisionAudit,
      ids.packageRecord,
      ids.profile,
      JSON.stringify({
        schemaVersion: 1,
        data: { decisionId: ids.decision },
      }),
    ]);
    await database.query(`
      insert into workshop_review_decisions (
        decision_id, submission_id, package_record_id, outcome,
        reviewer_profile_id, reviewer_effective_role, details_envelope,
        details_hash, audit_event_id
      ) values (
        $1, $2, $3, 'approved', $4, 'moderator', $5::jsonb, $6, $7
      )
    `, [
      ids.decision,
      ids.submission,
      ids.packageRecord,
      ids.profile,
      JSON.stringify(decisionEnvelope),
      canonicalHash(decisionEnvelope),
      ids.decisionAudit,
    ]);
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, version, planned_release_id, input_envelope, input_hash
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8
      )
    `, [
      ids.publication,
      ids.decision,
      ids.submission,
      ids.packageRecord,
      draft.version,
      ids.plannedRelease,
      JSON.stringify(buildPlanEnvelope),
      buildPlanHash,
    ]);
    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id,
        next_dispatch_at, dispatch_updated_at
      ) values ($1, $2, 'initial', $3, statement_timestamp(), statement_timestamp())
    `, [ids.initialAttempt, ids.publication, ids.profile]);
  });
}

async function seedPublicationAsset(): Promise<
  Awaited<ReturnType<typeof publicationAssetFacts>>
> {
  const facts = await publicationAssetFacts();
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id,
        package_record_id, draft_id, environment, state,
        declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at, ready_at,
        attachment_fingerprint, attached_asset_id, attached_draft_revision,
        attached_at, quota_released_at, created_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, 'preview', 'attached',
        $6, 'image/webp', 0, $7,
        '2026-07-19T00:03:00.000Z', '2026-07-19T00:01:00.000Z',
        $8, $9, 1, '2026-07-19T00:02:00.000Z',
        '2026-07-19T00:01:00.000Z', '2026-07-19T00:00:00.000Z',
        '2026-07-19T00:02:00.000Z'
      )
    `, [
      ids.sourceUploadIntent,
      ids.sourceUploadRequest,
      ids.profile,
      ids.packageRecord,
      ids.draft,
      facts.metadata.byteLength,
      ids.privateObject,
      'f'.repeat(64),
      ids.asset,
    ]);
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [ids.asset, ids.packageRecord]);
    await database.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id,
        package_record_id, environment, state, pathname, blob_url, blob_id,
        sha256, mime_type, normalizer_version, width, height, byte_length,
        blur_data_url, etag, reference_count
      ) values (
        $1, $2, $3, $4, 'preview', 'active', $5, $6, $7, $8,
        'image/webp', $9, $10, $11, $12, $13, $14, 1
      )
    `, [
      ids.privateObject,
      ids.sourceUploadIntent,
      ids.profile,
      ids.packageRecord,
      facts.sourcePathname,
      `https://private.example/${facts.sourcePathname}`,
      facts.metadata.blobId,
      facts.metadata.sha256,
      facts.metadata.normalizerVersion,
      facts.metadata.width,
      facts.metadata.height,
      facts.metadata.byteLength,
      facts.metadata.blurDataURL,
      'publication-asset-source-etag',
    ]);
    await database.query(`
      update workshop_authoring_drafts
      set content_envelope = $2::jsonb,
        content_hash = $3,
        payload_bytes = $4,
        base_content_hash = $3,
        base_payload_bytes = $4
      where draft_id = $1
    `, [
      ids.draft,
      JSON.stringify(facts.draftEnvelope),
      facts.sourceDraftHash,
      canonicalBytes(facts.draftEnvelope),
    ]);
    await database.query(`
      update workshop_validation_snapshots
      set source_draft_hash = $2,
        snapshot_hash = $3,
        content_envelope = $4::jsonb,
        payload_bytes = $5
      where snapshot_id = $1
    `, [
      ids.snapshot,
      facts.sourceDraftHash,
      facts.snapshotHash,
      JSON.stringify(facts.snapshotEnvelope),
      canonicalBytes(facts.snapshotEnvelope),
    ]);
    await database.query(`
      update workshop_validation_runs
      set report_envelope = $2::jsonb,
        report_hash = $3,
        submission_candidate_envelope = $4::jsonb,
        submission_content_hash = $5,
        submission_payload_bytes = $6
      where validation_run_id = $1
    `, [
      ids.validationRun,
      JSON.stringify(facts.reportEnvelope),
      facts.reportHash,
      JSON.stringify(facts.submissionEnvelope),
      facts.contentHash,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_unpublished_quota_allocations
      set content_bytes = $2
      where package_record_id = $1
    `, [
      ids.packageRecord,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_profile_usage
      set unpublished_content_bytes = $1,
        unpublished_private_blob_bytes = $2
      where profile_id = $3
    `, [
      canonicalBytes(facts.submissionEnvelope),
      facts.metadata.byteLength,
      ids.profile,
    ]);
    await database.query(`
      update workshop_submissions
      set content_hash = $2
      where submission_id = $1
    `, [ids.submission, facts.contentHash]);
    await database.query(`
      update workshop_release_publications
      set input_envelope = $2::jsonb,
        input_hash = $3
      where release_publication_id = $1
    `, [
      ids.publication,
      JSON.stringify(facts.buildPlanEnvelope),
      facts.buildPlanHash,
    ]);
    await database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [ids.submission, ids.asset, ids.privateObject, facts.metadata.blobId]);
    await database.query(`
      insert into workshop_unpublished_private_image_allocations (
        package_record_id, private_object_id
      ) values ($1, $2)
    `, [ids.packageRecord, ids.privateObject]);
  });
  return facts;
}

async function sealPublicationAssetLedger(
  facts: Awaited<ReturnType<typeof publicationAssetFacts>>,
  fence: Readonly<{
    attemptId: string;
    generation: number;
    workflowRunId: string;
  }>,
): Promise<void> {
  const services = createStepService(
    [ids.assetObject, ids.artifactObject, ids.build],
    { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
  );
  await services.buildAndPublishArtifact({
    releasePublicationId: ids.publication,
    ...fence,
  });
}

async function seedRelationTargetRelease(
  version: string,
  identitySeed: number,
): Promise<string> {
  const releaseId = publicationFixtureUuid(identitySeed);
  const releasePublicationId = publicationFixtureUuid(identitySeed + 1);
  const buildId = publicationFixtureUuid(identitySeed + 2);
  const artifactObjectId = publicationFixtureUuid(identitySeed + 8);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, 'Frost', 'A dependency fixture.',
        array['utility']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $7, 1, 'Ed25519', 'preview-key', 'preview', $8,
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z'
      )
    `, [
      releaseId,
      releasePublicationId,
      buildId,
      relationTargetPackageRecordId,
      '4'.repeat(64),
      version,
      '9'.repeat(64),
      artifactObjectId,
    ]);
  });
  return releaseId;
}

async function seedPackageRelationPublication(): Promise<void> {
  const facts = packageRelationPublicationFacts();
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at
      ) values ($1, 'mod', 'frost', $2, $3, $2, '2026-07-18T00:00:00Z')
    `, [relationTargetPackageRecordId, ids.profile, publisherId]);
    await database.query(`
      update workshop_validation_snapshots
      set source_draft_hash = $2,
        snapshot_hash = $3,
        content_envelope = $4::jsonb,
        payload_bytes = $5
      where snapshot_id = $1
    `, [
      ids.snapshot,
      facts.sourceDraftHash,
      facts.snapshotHash,
      JSON.stringify(facts.snapshotEnvelope),
      canonicalBytes(facts.snapshotEnvelope),
    ]);
    await database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = $2::jsonb,
        submission_content_hash = $3,
        submission_payload_bytes = $4
      where validation_run_id = $1
    `, [
      ids.validationRun,
      JSON.stringify(facts.submissionEnvelope),
      facts.contentHash,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_unpublished_quota_allocations
      set content_bytes = $2
      where package_record_id = $1
    `, [ids.packageRecord, canonicalBytes(facts.submissionEnvelope)]);
    await database.query(`
      update workshop_profile_usage
      set unpublished_content_bytes = $2
      where profile_id = $1
    `, [ids.profile, canonicalBytes(facts.submissionEnvelope)]);
    await database.query(`
      update workshop_submissions set content_hash = $2 where submission_id = $1
    `, [ids.submission, facts.contentHash]);
    await database.query(`
      update workshop_release_publications
      set input_envelope = $2::jsonb,
        input_hash = $3
      where release_publication_id = $1
    `, [
      ids.publication,
      JSON.stringify(facts.buildPlanEnvelope),
      facts.buildPlanHash,
    ]);
  });
  await seedRelationTargetRelease('1.0.0', 0x200);
}

function createStepService(
  generatedObjectIds: readonly string[] = [ids.artifactObject, ids.build],
  privateSource?: Readonly<{ pathname: string; bytes: Buffer }>,
  onPrivatePut?: () => void,
  onCryptoResolve?: () => void,
  runTransaction: typeof inTransaction = inTransaction,
  persistence = createDrizzleWorkshopPublicationPersistence(),
) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const manifestSigner = createEd25519DymodManifestSigner({
    trustDomain: 'preview',
    keyId: signingKeyId,
    privateKey,
  });
  const signatureVerifier = createEd25519DymodManifestVerifier({
    trustDomain: 'preview',
    keyIds: [signingKeyId],
    getPublicKey: (keyId) => keyId === signingKeyId ? publicKey : undefined,
  });
  const generatedIds = [...generatedObjectIds];
  return createWorkshopPublicationStepService<WorkshopDatabaseTransaction>({
    persistence,
    runTransaction,
    blobPlatform: createBlobPlatform(privateSource, onPrivatePut),
    crypto: { resolve: () => {
      onCryptoResolve?.();
      return { manifestSigner, signatureVerifier };
    } },
    // Node tests verify frozen bytes with the Sharp reference verifier;
    // Workers verify them through the Images binding.
    verifyImage: verifyNormalizedPublicationImage,
    generateId: () => {
      const id = generatedIds.shift();
      if (!id) throw new Error('Publication integration ID sequence exhausted');
      return id;
    },
  });
}

function initialPublicationAddress(workflowRunId: string) {
  return {
    releasePublicationId: ids.publication,
    attemptId: ids.initialAttempt,
    workflowRunId,
  };
}

const sealRecordCaptured = new Error('Publication seal record captured before writing');

/** Runs the real zero-image build up to its seal and returns the unwritten record. */
async function captureZeroImageSealRecord(
  workflowRunId: string,
): Promise<SealPublicationBuildRecord> {
  const persistence = createDrizzleWorkshopPublicationPersistence();
  let captured: SealPublicationBuildRecord | undefined;
  const services = createStepService(undefined, undefined, undefined, undefined, inTransaction, {
    ...persistence,
    sealBuild: (_transaction, record) => {
      captured = record;
      return Promise.reject(sealRecordCaptured);
    },
  });
  await services.registerAndClaimAttempt(initialPublicationAddress(workflowRunId));
  await expect(services.buildAndPublishArtifact({
    ...initialPublicationAddress(workflowRunId),
    generation: 1,
  })).rejects.toBe(sealRecordCaptured);
  if (!captured) throw new Error('Expected the build to reach its seal');
  return captured;
}

const maximumInventoryAssetIds = Array.from(
  { length: 100 },
  (_, index) => publicationFixtureUuid(0x6000 + index),
);

async function seedMaximumInventoryAssetIdentities(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      select asset_id, $2 from unnest($1::uuid[]) asset_id
    `, [maximumInventoryAssetIds, ids.packageRecord]);
  });
}

/** Extends a captured zero-image record to the 100-image archive limit. */
function withMaximumAssetInventory(
  record: SealPublicationBuildRecord,
): SealPublicationBuildRecord {
  const lineage = record.build.data.buildPlan.data.sourceLineage;
  const artifact = record.objects.find(({ object }) => object.kind === 'artifact');
  if (!artifact || record.objects.length !== 1) throw new Error('Expected a zero-image record');
  const assets = maximumInventoryAssetIds.map((assetId, ordinal) => {
    const sha256 = createHash('sha256').update(`publication-inventory-asset-${ordinal}`).digest('hex');
    return {
      objectId: publicationFixtureUuid(0x5000 + ordinal),
      ordinal,
      pathname: buildReleaseImageBlobPathname({
        packageRecordId: lineage.packageRecordId,
        version: lineage.version,
        sha256,
      }),
      object: {
        kind: 'asset',
        assetId: `asset_${assetId}`,
        normalizerVersion: 'static-lossless-webp-v3',
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 16 + ordinal,
        height: 9 + ordinal,
        byteLength: 1024 + ordinal,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    } satisfies SealPublicationBuildRecord['objects'][number];
  });
  const objects = [...assets, { ...artifact, ordinal: assets.length }];
  const objectInventoryHash = publicationCanonicalIdentity({
    schemaVersion: 1,
    releasePublicationId: lineage.releasePublicationId,
    buildPlanHash: record.build.data.buildPlanHash,
    objects: objects.map(({ ordinal, pathname, object }) => ({ ordinal, pathname, object })),
  }).sha256;
  const persisted = record.build.envelope as { schemaVersion: number; data: Record<string, unknown> };
  const envelope = {
    ...persisted,
    data: {
      ...persisted.data,
      objectInventoryHash,
      assetObjectIds: assets.map(({ objectId }) => objectId).sort(),
    },
  };
  const hash = publicationCanonicalIdentity(envelope).sha256;
  return {
    ...record,
    objectInventoryHash,
    objects,
    build: { data: decodePersistedPublicationBuild(envelope, hash).data, envelope, hash },
  };
}

/**
 * A restored PGlite data directory resumes its sequences after their pre-logged
 * window, so advance the revision once first to make later deltas exact.
 */
async function settleTrustedCatalogRevisionSequence(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      update workshop_trusted_catalog_identity
      set revision = nextval('workshop_trusted_catalog_revision_seq')
    `);
  });
}

async function readTrustedCatalogRevision(): Promise<bigint> {
  const result = await testDatabase.database.query<{ revision: string }>(
    'select revision::text from workshop_trusted_catalog_identity',
  );
  return BigInt(result.rows[0]!.revision);
}

async function readSealedInventoryCounts() {
  const result = await testDatabase.database.query<{
    objects: number;
    builds: number;
    sealed: boolean;
  }>(`
    select (select count(*)::int from workshop_release_publication_objects
      where release_publication_id = $1) objects,
      (select count(*)::int from workshop_publication_builds
      where release_publication_id = $1) builds,
      (select object_plan_sealed_at is not null from workshop_release_publications
      where release_publication_id = $1) sealed
  `, [ids.publication]);
  return result.rows[0];
}

async function readPublicationStatus(releasePublicationId: string) {
  const result = await inTransaction((transaction) => (
    createDrizzleWorkshopPublicationPersistence().readStatus(
      transaction,
      releasePublicationId,
    )
  ));
  if (!result.ok) {
    throw new TypeError(`Publication status read failed: ${result.code}`);
  }
  return result.value;
}

function readPublicationOperations() {
  return inTransaction(transaction => (
    createDrizzleWorkshopPublicationPersistence().listOperations(transaction, {
      allowedPackageTypes: ['mod'],
      query: { packageType: 'all', cursor: null, limit: 1 },
    })
  ));
}


async function readUnpublishedQuotaState() {
  const state = await testDatabase.database.query<{
    unpublished_content_bytes: number;
    unpublished_private_blob_bytes: number;
    allocation_count: number;
    private_allocation_count: number;
    private_object_quota_released: boolean | null;
  }>(`
    select usage.unpublished_content_bytes::int unpublished_content_bytes,
      usage.unpublished_private_blob_bytes::int unpublished_private_blob_bytes,
      (
        select count(*)::int
        from workshop_unpublished_quota_allocations allocation
        where allocation.package_record_id = $2
      ) allocation_count,
      (
        select count(*)::int
        from workshop_unpublished_private_image_allocations allocation
        where allocation.package_record_id = $2
      ) private_allocation_count,
      (
        select object.quota_released_at is not null
        from workshop_private_image_objects object
        where object.private_object_id = $3
      ) private_object_quota_released
    from workshop_profile_usage usage
    where usage.profile_id = $1
  `, [ids.profile, ids.packageRecord, ids.privateObject]);
  return state.rows[0];
}

async function publishPreparedAssets(
  services: ReturnType<typeof createStepService>,
  fence: Parameters<
    typeof services.listUnverifiedAssetObjectIds
  >[0],
): Promise<Readonly<{ verifiedCount: number }>> {
  const work = await services.listUnverifiedAssetObjectIds(fence);
  for (const objectId of work.objectIds) {
    await services.publishAsset(fence, objectId);
  }
  return Object.freeze({ verifiedCount: work.objectIds.length });
}

async function prepareCurrentEligibilityFixture() {
  await seedPackageRelationPublication();
  const services = createStepService();
  const persistence = createDrizzleWorkshopPublicationPersistence();
  const fence = { ...initialPublicationAddress('publication-integration-current-eligibility'), generation: 1 };
  await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
  await services.buildAndPublishArtifact(fence);
  await publishPreparedAssets(services, fence);
  return Object.freeze({ persistence, fence });
}

async function readCurrentEligibility(
  fixture: Awaited<ReturnType<typeof prepareCurrentEligibilityFixture>>,
) {
  return inTransaction(async (transaction) => {
    const read = await fixture.persistence.readFinalization(
      transaction,
      fixture.fence,
    );
    if (!read.ok) return read;
    return fixture.persistence.lockCurrentEligibility(
      transaction,
      fixture.fence,
      read.value,
    );
  });
}

const registryFixture = {
  request: publicationFixtureUuid(0x300),
  releaseDocumentObject: publicationFixtureUuid(0x301),
  indexObject: publicationFixtureUuid(0x302),
  snapshot: publicationFixtureUuid(0x303),
  claim: publicationFixtureUuid(0x304),
  indexSha256: 'e'.repeat(64),
} as const;

function registryReleaseSource() {
  const publisher = {
    publisherId,
    currentDisplayName: 'Publisher',
    currentAvatarUrl: null,
  } as const;
  const release = {
    version: draft.version,
    availability: 'available',
    displayName: 'Snow',
    summary: 'A publication integration fixture.',
    tags: draft.tags,
    publishedAt: '2026-07-19T01:00:00.000Z',
    counts: {
      openingPresets: 0,
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      styles: 0,
      assets: 0,
    },
    dependencies: { [relationTargetPackageId]: '^1.0.0' },
    conflicts: {},
    thumbnail: null,
    releaseDocument: {
      pathname:
        `packages/${ids.packageRecord}/releases/${draft.version}/release-document.json`,
      sha256: 'c'.repeat(64),
      byteLength: 256,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: 'd'.repeat(64),
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  } as const;

  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId: ids.publication,
    plannedReleaseId: ids.plannedRelease,
    package: {
      packageRecordId: ids.packageRecord,
      packageId,
      type: 'mod',
      publisher,
    },
    release,
    targetPackage: {
      packageId,
      type: 'mod',
      availability: 'available',
      publisher,
      releases: [release],
    },
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId,
        publicProjectionRevision: 0,
        publicProjectionChangedAt: '2026-07-19T00:00:00.000Z',
      },
    },
  });
}

async function seedSucceededRegistryAuditEvidence(): Promise<void> {
  const source = registryReleaseSource();
  if (source.data.kind !== 'release_published') {
    throw new TypeError('Expected Registry release publication source');
  }
  const releaseDocument = source.data.release.releaseDocument;
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope,
        source_hash, status, allocated_generation, attempt_count,
        completed_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'release_published', $2,
        $3, $4, $5, 0, '2026-07-19T01:00:00.000Z', $6::jsonb,
        $7, 'succeeded', 1, 1, '2026-07-19T02:00:00.000Z',
        '2026-07-19T01:00:00.000Z', '2026-07-19T02:00:00.000Z'
      )
    `, [
      registryFixture.request,
      `release:${ids.publication}:completed`,
      ids.packageRecord,
      ids.publication,
      ids.plannedRelease,
      JSON.stringify(source),
      canonicalHash(source),
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length, media_type, status, url, etag,
        written_at, verified_at, created_at, updated_at
      ) values (
        $1, 'preview', 'preview', 'workshop-preview-blob-public',
        'release_document', $2, $3, $4, $5, $6, $5, $6,
        'application/json', 'verified', $7, $8,
        '2026-07-19T01:30:00.000Z', '2026-07-19T01:31:00.000Z',
        '2026-07-19T01:00:00.000Z', '2026-07-19T01:31:00.000Z'
      )
    `, [
      registryFixture.releaseDocumentObject,
      ids.publication,
      ids.plannedRelease,
      releaseDocument.pathname,
      releaseDocument.sha256,
      releaseDocument.byteLength,
      `${publicOrigin}/${releaseDocument.pathname}`,
      'release-document-etag',
    ]);
  });
}

function registryDescriptor(generation: string) {
  return {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation,
    createdAt: '2026-07-19T02:00:00.000Z',
    expiresAt: '2026-07-26T02:00:00.000Z',
    contentBaseUrl: 'https://preview.example/',
    indexPath:
      `workshop-static/registry/v1/indexes/${registryFixture.indexSha256}.json`,
    indexSha256: registryFixture.indexSha256,
    indexByteLength: 512,
    signature: {
      algorithm: 'Ed25519',
      keyId: 'preview-registry-v1',
      value: 'A'.repeat(86),
    },
  } as const;
}

async function prepareRegistrySnapshotFixture(options: Readonly<{
  claimToken?: string;
  claimedBy?: string;
}> = {}) {
  const persistence = createDrizzleRegistryPublicationPersistence();
  await inTransaction((transaction) => persistence.prepareRequest(transaction, {
    requestId: registryFixture.request,
    environment: 'preview',
    trustDomain: 'preview',
    idempotencyKey: `release:${ids.publication}`,
    sourceChangedAt: '2026-07-19T01:00:00.000Z',
    sourceEnvelope: registryReleaseSource(),
    packageRecordId: ids.packageRecord,
    relatedPackageRecords: {
      [relationTargetPackageId]: relationTargetPackageRecordId,
    },
    releaseDocumentObjectId: registryFixture.releaseDocumentObject,
  }));
  const claimed = await inTransaction((transaction) => persistence.claimNextRequest(
    transaction,
    {
      environment: 'preview',
      trustDomain: 'preview',
      claimedBy: options.claimedBy ?? 'publication-integration',
      claimToken: options.claimToken ?? registryFixture.claim,
      leaseSeconds: 60,
      claimScope: 'release',
      expectedRequestId: registryFixture.request,
    },
  ));
  if (claimed.status !== 'claimed') {
    throw new TypeError('Registry publication fixture could not claim its request');
  }
  const fence = {
    requestId: registryFixture.request,
    claimToken: options.claimToken ?? registryFixture.claim,
  } as const;
  const publishObject = async (objectId: string) => inTransaction(async (transaction) => {
    await persistence.recordObjectWritten(transaction, {
      fence,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    await persistence.recordObjectVerified(transaction, { fence, objectId });
  });
  await publishObject(registryFixture.releaseDocumentObject);
  const plan = await inTransaction((transaction) => persistence.planIndexSnapshot(
    transaction,
    {
      fence,
      indexObjectId: registryFixture.indexObject,
      snapshotId: registryFixture.snapshot,
      indexSha256: registryFixture.indexSha256,
      indexByteLength: 512,
    },
  ));
  await publishObject(plan.indexObject.objectId);
  return Object.freeze({
    persistence,
    fence,
    descriptor: registryDescriptor(claimed.claim.request.allocatedGeneration),
  });
}

async function expireRegistryAndPublicationLeases(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.exec(`
      begin;
      update workshop_registry_publication_requests
      set lease_expires_at = statement_timestamp() - interval '1 minute'
      where request_id = '${registryFixture.request}';
      update workshop_publication_attempts
      set created_at = statement_timestamp() - interval '12 minutes',
        started_at = statement_timestamp() - interval '11 minutes',
        lease_acquired_at = statement_timestamp() - interval '11 minutes',
        lease_renewed_at = statement_timestamp() - interval '11 minutes',
        lease_expires_at = statement_timestamp() - interval '1 minute'
      where attempt_id = '${ids.initialAttempt}';
      update workshop_release_publications publication
      set lease_acquired_at = attempt.lease_acquired_at,
        lease_renewed_at = attempt.lease_renewed_at,
        lease_expires_at = attempt.lease_expires_at
      from workshop_publication_attempts attempt
      where publication.release_publication_id = '${ids.publication}'
        and attempt.attempt_id = '${ids.initialAttempt}';
      commit;
    `);
  });
}

const actor: WorkshopActor = {
  profileId: ids.profile,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await seedApprovedPublication();
});

afterEach(async () => {
  dispatchRuntime.current = undefined;
  await testDatabase.close();
});

describe('Drizzle Workshop publication runtime', () => {
  it.each([
    { operation: 'readPlanning', relation: 'workshop_submission_lineage' },
    { operation: 'readSealedBuild', relation: 'workshop_publication_builds' },
    { operation: 'listAssetTasks', relation: 'workshop_submission_lineage' },
    { operation: 'listAssetTasks', relation: 'workshop_private_image_objects' },
    { operation: 'readFinalization', relation: 'workshop_submission_lineage' },
  ] as const)('keeps a failed $operation database read retryable ($relation)', async ({
    operation,
    relation,
  }) => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-read-failure'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await services.buildAndPublishArtifact(fence);
    if (operation === 'readFinalization') await publishPreparedAssets(services, fence);

    // Inject a connection failure at the SQL execution boundary, after earlier
    // reads have succeeded, without replacing the persistence implementation.
    const unavailable = new Error('Database connection temporarily unavailable');
    const unavailableDatabase = drizzle(testDatabase.database, {
      schema: databaseSchema,
      logger: { logQuery(query) {
        if (query.startsWith('select ') && query.includes(`"${relation}"`)) {
          throw unavailable;
        }
      } },
    }) as unknown as WorkshopDatabase;
    const error = await unavailableDatabase.transaction(async transaction => (
      await persistence[operation](transaction, fence)
    )).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(classifyPublicationFailure('finalization', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running',
    });
    await expect(inTransaction(async transaction => await persistence[operation](transaction, fence)))
      .resolves.toMatchObject({ ok: true });
  });

  it('rolls back a build seal after failed inventory readback and permits retry', async () => {
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const unavailable = new Error('Database connection temporarily unavailable');
    let inventoryReads = 0;
    const unavailableDatabase = drizzle(testDatabase.database, {
      schema: databaseSchema,
      logger: { logQuery(query) {
        if (query.startsWith('select ')
          && query.includes('"workshop_release_publication_object_lineage"')
          && ++inventoryReads === 2) {
          throw unavailable;
        }
      } },
    }) as unknown as WorkshopDatabase;
    const services = createStepService(
      [ids.artifactObject, ids.build, ids.artifactObject, ids.build],
      undefined,
      undefined,
      undefined,
      operation => unavailableDatabase.transaction(operation),
    );
    const fence = { ...initialPublicationAddress('publication-integration-seal-readback-failure'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const error = await services.buildAndPublishArtifact(fence).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(classifyPublicationFailure('artifact_build', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    await expect(inTransaction(transaction => persistence.readSealedBuild(transaction, fence)))
      .resolves.toEqual({ ok: true, value: null });
    await expect(testDatabase.database.query(`
      select (select count(*)::int from workshop_publication_builds
        where release_publication_id = $1) builds,
        (select count(*)::int from workshop_release_publication_objects
        where release_publication_id = $1) objects
    `, [ids.publication])).resolves.toMatchObject({ rows: [{ builds: 0, objects: 0 }] });

    await services.buildAndPublishArtifact(fence);
    await expect(inTransaction(transaction => persistence.readSealedBuild(transaction, fence)))
      .resolves.toMatchObject({
        ok: true,
        value: { artifact: { status: 'verified' } },
      });
  });

  it.each([
    { images: 0 },
    { images: 100 },
  ])('seals a $images-image inventory with one guarded multi-row write', async ({ images }) => {
    const captured = await captureZeroImageSealRecord(`publication-integration-batched-seal-${images}`);
    if (images > 0) await seedMaximumInventoryAssetIdentities();
    const record = images === 0 ? captured : withMaximumAssetInventory(captured);
    expect(record.objects).toHaveLength(images + 1);
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const plan = record.build.data.buildPlan.data;

    await settleTrustedCatalogRevisionSequence();
    const revisionBefore = await readTrustedCatalogRevision();
    const statements: QueryLogEntry[] = [];
    const sealed = await inLoggedTransaction(testDatabase.database, statements, (transaction) => (
      persistence.sealBuild(transaction, record)
    ));
    if (!sealed.ok) throw new Error(`Expected a sealed build: ${sealed.code}`);
    // The statement-level trusted-catalog trigger fires once for the whole
    // inventory instead of once per object.
    expect(await readTrustedCatalogRevision() - revisionBefore).toBe(1n);
    expect(statements.filter(({ query }) => (
      query.startsWith('insert into "workshop_release_publication_objects"')
    ))).toHaveLength(1);

    const ledger = [...sealed.value.assets, sealed.value.artifact]
      .sort((left, right) => left.ordinal - right.ordinal);
    expect(ledger.map(({ objectId, ordinal, pathname, object }) => ({
      objectId, ordinal, pathname, object,
    }))).toEqual(record.objects);
    for (const object of ledger) {
      const artifact = object.object.kind === 'artifact';
      expect(object).toMatchObject({
        releasePublicationId: ids.publication,
        buildPlanHash: record.build.data.buildPlanHash,
        objectInventoryHash: record.objectInventoryHash,
        owner: { packageRecordId: ids.packageRecord, packageId, version: plan.sourceLineage.version },
        environment: plan.environment,
        store: artifact ? 'private' : 'public',
        storeIdentity: artifact
          ? privateStoreIdentityForEnvironment(plan.environment)
          : plan.publicStoreIdentity,
        publicOrigin: plan.publicOrigin,
        status: 'planned',
        writtenAt: null,
        verifiedAt: null,
        updatedAt: object.createdAt,
      });
    }
    await expect(testDatabase.database.query(`
      select count(*)::int objects,
        count(*) filter (where updated_by_attempt_id = $2
          and updated_by_generation = 1
          and updated_by_workflow_run_id = $3)::int fenced
      from workshop_release_publication_objects
      where release_publication_id = $1
    `, [ids.publication, record.fence.attemptId, record.fence.workflowRunId])).resolves.toMatchObject({
      rows: [{ objects: images + 1, fenced: images + 1 }],
    });
    await expect(inTransaction((transaction) => persistence.readSealedBuild(transaction, record.fence)))
      .resolves.toEqual(sealed);

    // An exact replay returns the stored identity without writing the inventory again.
    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, record)))
      .resolves.toEqual(sealed);
    expect(await readTrustedCatalogRevision() - revisionBefore).toBe(1n);
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: images + 1,
      builds: 1,
      sealed: true,
    });
  });

  it('rolls back a failed maximum-image seal completely and permits retry', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-batched-seal-rollback'),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    // The last image repeats the first image's bytes under its own asset
    // identity; the ledger's per-publication uniqueness rejects it mid-statement.
    const [first] = record.objects;
    const conflicting: SealPublicationBuildRecord = {
      ...record,
      objects: record.objects.map((object, index) => (
        index === 99 && object.object.kind === 'asset' && first?.object.kind === 'asset'
          ? {
              ...object,
              pathname: first.pathname,
              object: { ...first.object, assetId: object.object.assetId },
            }
          : object
      )),
    };
    const revisionBefore = await readTrustedCatalogRevision();
    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, conflicting)))
      .rejects.toBeInstanceOf(Error);
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: 0,
      builds: 0,
      sealed: false,
    });
    expect(await readTrustedCatalogRevision()).toBe(revisionBefore);

    await expect(inTransaction((transaction) => persistence.sealBuild(transaction, record)))
      .resolves.toMatchObject({ ok: true });
    await expect(readSealedInventoryCounts()).resolves.toEqual({
      objects: 101,
      builds: 1,
      sealed: true,
    });
  });

  it('applies the publication-object row guard to every row of a multi-row insert', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-batched-seal-guard'),
    );
    await seedMaximumInventoryAssetIdentities();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const rollback = new Error('Discard the sealed inventory after reading its rows');
    let rows: Record<string, unknown>[] = [];
    await expect(inTransaction(async (transaction) => {
      const sealed = await persistence.sealBuild(transaction, record);
      if (!sealed.ok) throw new Error(`Expected a sealed build: ${sealed.code}`);
      const result = await transaction.execute<{ objects: Record<string, unknown>[] }>(sql`
        select coalesce(jsonb_agg(to_jsonb(object) order by ordinal), '[]'::jsonb) objects
        from workshop_release_publication_objects object
        where release_publication_id = ${ids.publication}
      `);
      rows = result.rows[0]!.objects;
      throw rollback;
    })).rejects.toBe(rollback);
    expect(rows).toHaveLength(101);
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0, sealed: false });

    const insertRows = (value: readonly Record<string, unknown>[]) => testDatabase.database.query(`
      insert into workshop_release_publication_objects
      select * from jsonb_populate_recordset(
        null::workshop_release_publication_objects, $1::jsonb
      )
    `, [JSON.stringify(value)]);
    const withLastRow = (patch: Record<string, unknown>) => rows.map((row, index) => (
      index === rows.length - 1 ? { ...row, ...patch } : row
    ));
    // Only the final row carries a stale generation fence.
    await expect(insertRows(withLastRow({ updated_by_generation: 2 })))
      .rejects.toMatchObject({ code: '23514' });
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0 });
    // Only the final row claims a provider-written status before sealing.
    await expect(insertRows(withLastRow({ status: 'written' })))
      .rejects.toMatchObject({ code: '23514' });
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 0 });

    await insertRows(rows);
    await expect(readSealedInventoryCounts()).resolves.toMatchObject({ objects: 101 });
  });

  it('cleans a failed 100-image first publication through its package-deletion handoff', async () => {
    const record = withMaximumAssetInventory(
      await captureZeroImageSealRecord('publication-integration-cleanup-handoff'),
    );
    await seedMaximumInventoryAssetIdentities();
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence().sealBuild(transaction, record)
    ))).resolves.toMatchObject({ ok: true });
    await createStepService().recordExecutionFailure({
      address: record.fence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure before any object was written',
      },
    });

    let generatedIdSeed = 0x7000;
    const nextId = () => publicationFixtureUuid(generatedIdSeed++);
    const deleted = await inTransaction((transaction) => deleteWorkshopUnpublishedPackage(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageRecordId: ids.packageRecord } },
      { generateId: nextId, generateCleanupRecordId: nextId },
    ));
    const [cleanupBatchId] = deleted.response.cleanupBatchIds ?? [];
    if (!cleanupBatchId) throw new Error('Expected a publication cleanup handoff');
    await expect(testDatabase.database.query(`
      select count(*)::int items,
        count(*) filter (where kind = 'asset')::int assets,
        count(*) filter (where kind = 'artifact')::int artifacts
      from workshop_blob_cleanup_items where cleanup_batch_id = $1
    `, [cleanupBatchId])).resolves.toMatchObject({
      rows: [{ items: 101, assets: 100, artifacts: 1 }],
    });

    const cleanup = createDrizzleWorkshopPublicationCleanupPersistence();
    const readCounters = async () => (await testDatabase.database.query<{
      status: string;
      deleted_item_count: number;
      deleted_items: number;
    }>(`
      select batch.status, batch.deleted_item_count,
        (select count(*)::int from workshop_blob_cleanup_items item
          where item.cleanup_batch_id = batch.cleanup_batch_id
            and item.status = 'deleted') deleted_items
      from workshop_blob_cleanup_batches batch
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId])).rows[0];
    let clock = Date.now() + 60_000;
    const tick = () => new Date(clock += 1_000).toISOString();
    const readPerClaim: number[] = [];
    let deletedCount = 0;
    for (;;) {
      const claimedAt = tick();
      const statements: ReturnedRowsEntry[] = [];
      const claim = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => (
        cleanup.claimBatch(transaction, {
          cleanupBatchId,
          environment: 'preview',
          maxItemsPerBatch: 4,
          maxWorkflowRunsPerBatch: 4,
          claimedAt,
          staleBefore: new Date(Date.parse(claimedAt) - 5 * 60_000).toISOString(),
        })
      ));
      if (claim.kind === 'waiting') {
        await expect(inTransaction((transaction) => cleanup.recordWorkflowRunsTerminal(transaction, {
          cleanupBatchId,
          claimUpdatedAt: claim.claimUpdatedAt,
          workflowRunIds: claim.workflowRuns.map(({ workflowRunId }) => workflowRunId),
          terminalAt: tick(),
        }))).resolves.toBe(true);
        continue;
      }
      if (claim.kind !== 'cleanup') throw new Error(`Unexpected cleanup claim ${claim.kind}`);
      readPerClaim.push(completeCleanupItemRowsRead(statements));
      expect(claim.items.map(({ ordinal }) => ordinal)).toEqual(
        Array.from({ length: Math.min(4, 101 - deletedCount) }, (_, index) => deletedCount + index),
      );
      for (const item of claim.items) {
        expect(item.object.kind).toBe(item.ordinal === 100 ? 'artifact' : 'asset');
        await expect(inTransaction((transaction) => cleanup.recordItemDeleted(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt: claim.claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          deletedAt: tick(),
        }))).resolves.toBe(true);
        deletedCount += 1;
        await expect(readCounters()).resolves.toEqual({
          status: 'running',
          deleted_item_count: deletedCount,
          deleted_items: deletedCount,
        });
      }
      if (!claim.hasMoreItems) {
        await expect(inTransaction((transaction) => cleanup.completeBatch(transaction, {
          cleanupBatchId,
          claimUpdatedAt: claim.claimUpdatedAt,
          completedAt: tick(),
        }))).resolves.toBe('completed');
        break;
      }
      await expect(inTransaction((transaction) => cleanup.recordBatchFailure(transaction, {
        cleanupBatchId,
        claimUpdatedAt: claim.claimUpdatedAt,
        failure: PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
        failedAt: tick(),
      }))).resolves.toBe(true);
    }

    expect(readPerClaim).toHaveLength(26);
    expect(readPerClaim.every((rows) => rows <= 4)).toBe(true);
    expect(readPerClaim.reduce((total, rows) => total + rows, 0)).toBe(101);
    await expect(readCounters()).resolves.toEqual({
      status: 'succeeded',
      deleted_item_count: 101,
      deleted_items: 101,
    });
  });

  it('continues to reject corrupted frozen Submission content', async () => {
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-integration-corrupt-submission'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs
        set submission_candidate_envelope = jsonb_set(
          submission_candidate_envelope, '{data,summary}', '"Corrupted content"'::jsonb
        )
        where validation_run_id = $1
      `, [ids.validationRun]);
    });
    await expect(inTransaction(transaction => (
      createDrizzleWorkshopPublicationPersistence().readPlanning(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('resolves mixed frozen asset sources by their exact release and asset pair', async () => {
    const facts = await seedPublicationAsset();
    const inherited: {
      releaseId: string; assetId: string; objectId: string;
      publicationId: string; version: string; etag: string;
    }[] = [];
    for (const [index, seed] of [0x330, 0x350].entries()) {
      inherited.push({
        releaseId: await seedRelationTargetRelease(`0.${index + 1}.0`, seed),
        assetId: publicationFixtureUuid(seed + 9),
        objectId: publicationFixtureUuid(seed + 10),
        publicationId: publicationFixtureUuid(seed + 1),
        version: `0.${index + 1}.0`,
        etag: `inherited-source-${index}`,
      });
    }
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await inTransaction(async transaction => {
        for (const source of inherited) {
          await transaction.update(databaseSchema.workshopPackageReleases)
            .set({ packageRecordId: ids.packageRecord })
            .where(eq(databaseSchema.workshopPackageReleases.releaseId, source.releaseId));
          const pathname = buildReleaseImageBlobPathname({
            packageRecordId: ids.packageRecord, version: source.version,
            sha256: facts.metadata.sha256,
          });
          const timestamp = new Date('2026-07-19T00:00:00Z');
          await transaction.insert(databaseSchema.workshopReleasePublicationObjects).values({
            objectId: source.objectId, releasePublicationId: source.publicationId,
            ordinal: 0, buildPlanHash: 'a'.repeat(64), objectInventoryHash: 'b'.repeat(64),
            packageRecordId: ids.packageRecord, version: source.version,
            kind: 'asset', assetId: source.assetId, environment: 'preview',
            store: 'public', storeIdentity: buildPlan.publicStoreIdentity, publicOrigin,
            pathname, blobId: facts.metadata.blobId, sha256: facts.metadata.sha256,
            byteLength: facts.metadata.byteLength, normalizerVersion: facts.metadata.normalizerVersion,
            mimeType: facts.metadata.mimeType, width: facts.metadata.width,
            height: facts.metadata.height, blurDataUrl: facts.metadata.blurDataURL,
            status: 'verified', url: `${publicOrigin}/${pathname}`,
            downloadUrl: getDownloadUrl(`${publicOrigin}/${pathname}`), etag: source.etag,
            contentType: 'image/webp', updatedByAttemptId: ids.initialAttempt,
            updatedByGeneration: 1, updatedByWorkflowRunId: 'historical-publication',
            createdAt: timestamp, writtenAt: timestamp, verifiedAt: timestamp, updatedAt: timestamp,
          });
          await transaction.insert(databaseSchema.workshopPackageReleaseAssets).values({
            releaseId: source.releaseId, packageRecordId: ids.packageRecord,
            assetId: source.assetId, objectId: source.objectId,
            label: 'Inherited image', virtualPath: `assets/${source.assetId}.webp`,
          });
        }
      });
    });
    const mixedContent = submissionContentCodec.encode({
      ...facts.submissionEnvelope.data,
      assets: {
        ...facts.submissionEnvelope.data.assets,
        ...Object.fromEntries(inherited.map(source => [`asset_${source.assetId}`, {
          label: 'Inherited image', path: `assets/${source.assetId}.webp`,
          blobId: facts.metadata.blobId,
          source: {
            kind: 'inherited_release', environment: 'preview', releaseId: source.releaseId,
            assetId: `asset_${source.assetId}`, ...facts.metadata,
          },
        }])),
      },
    });
    async function replaceSubmission(envelope: typeof mixedContent) {
      const hash = canonicalHash(envelope);
      const plan = { ...facts.buildPlanEnvelope, data: {
        ...facts.buildPlanEnvelope.data,
        sourceLineage: { ...facts.buildPlanEnvelope.data.sourceLineage, contentHash: hash },
      } };
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await inTransaction(async transaction => {
          await transaction.update(databaseSchema.workshopValidationRuns).set({
            submissionCandidateEnvelope: envelope, submissionContentHash: hash,
            submissionPayloadBytes: canonicalBytes(envelope),
          }).where(eq(databaseSchema.workshopValidationRuns.validationRunId, ids.validationRun));
          await transaction.update(databaseSchema.workshopSubmissions).set({ contentHash: hash })
            .where(eq(databaseSchema.workshopSubmissions.submissionId, ids.submission));
          await transaction.update(databaseSchema.workshopReleasePublications).set({
            inputEnvelope: plan, inputHash: canonicalHash(plan),
          }).where(eq(databaseSchema.workshopReleasePublications.releasePublicationId, ids.publication));
        });
      });
    }
    await replaceSubmission(mixedContent);
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-integration-mixed-sources'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const planning = () => inTransaction(transaction => persistence.readPlanning(transaction, fence));
    await expect(planning()).resolves.toMatchObject({
      ok: true, value: { assets: expect.arrayContaining([
        expect.objectContaining({ assetId: facts.assetId, access: 'private', etag: 'publication-asset-source-etag' }),
        ...inherited.map(source => expect.objectContaining({
          assetId: `asset_${source.assetId}`, access: 'public', etag: source.etag,
        })),
      ]) },
    });

    // The same metadata in another release cannot satisfy the frozen pair.
    const displaced = structuredClone(mixedContent);
    const displacedSource = displaced.data.assets[`asset_${inherited[0]!.assetId}`]!.source;
    if (displacedSource.kind !== 'inherited_release') throw new Error('Expected inherited source');
    displacedSource.releaseId = inherited[1]!.releaseId;
    await replaceSubmission(displaced);
    await expect(planning()).resolves.toEqual({ ok: false, code: 'data_integrity' });
    await replaceSubmission(mixedContent);

    const invalidContent = structuredClone(mixedContent);
    invalidContent.data.entries = {};
    invalidContent.data.ordering.worldbookOrder = ['entry_missing'];
    await replaceSubmission(invalidContent);
    const invalidPlanning = await planning();
    expect(invalidPlanning).toMatchObject({
      ok: false, code: 'data_integrity', cause: { name: 'ZodError', issues: expect.any(Array) },
    });
    expect(() => unwrapPublicationPersistenceResult(invalidPlanning)).toThrow(
      expect.objectContaining({ cause: expect.any(Error) }),
    );
    await replaceSubmission(mixedContent);

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await inTransaction(transaction => transaction.delete(databaseSchema.workshopPackageReleaseAssets)
        .where(eq(databaseSchema.workshopPackageReleaseAssets.objectId, inherited[1]!.objectId)));
    });
    await expect(planning()).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('claims an expired Registry head recovery once without crossing the Publication fence', async () => {
    await seedPackageRelationPublication();
    const workflowRunId = `publication-${ids.initialAttempt}`;
    const service = createStepService();
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    });
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(fence);
    await publishPreparedAssets(service, fence);
    await prepareRegistrySnapshotFixture({
      claimToken: ids.initialAttempt,
      claimedBy: `release-publication:${ids.initialAttempt}`,
    });
    expect(await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ))).toBeNull();

    await expireRegistryAndPublicationLeases();

    const [lease] = (await testDatabase.database.query<{
      acquired_equal: boolean;
      renewed_equal: boolean;
      expires_equal: boolean;
      workflow_equal: boolean;
      generation_equal: boolean;
    }>(`
      select attempt.lease_acquired_at = publication.lease_acquired_at acquired_equal,
        attempt.lease_renewed_at = publication.lease_renewed_at renewed_equal,
        attempt.lease_expires_at = publication.lease_expires_at expires_equal,
        attempt.workflow_run_id = publication.active_workflow_run_id workflow_equal,
        attempt.generation = publication.lease_generation generation_equal
      from workshop_publication_attempts attempt
      join workshop_release_publications publication using (release_publication_id)
      where attempt.attempt_id = '${ids.initialAttempt}'
    `)).rows;
    expect(lease).toEqual({
      acquired_equal: true,
      renewed_equal: true,
      expires_equal: true,
      workflow_equal: true,
      generation_equal: true,
    });

    const candidate = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    expect(candidate).toMatchObject({
      kind: 'eligible',
      attemptId: ids.initialAttempt,
      workflowRunId,
      recoveryAttemptCount: 0,
    });
    if (candidate?.kind !== 'eligible') throw new TypeError('Expected expired workflow');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('claimed');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('lost');
    const current = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (current?.kind !== 'eligible') throw new TypeError('Expected recoverable workflow');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', current)
    ))).toBe('cooldown');

    for (const expectedCount of [1, 2]) {
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await testDatabase.database.query(`
          update workshop_publication_attempts
          set recovery_claimed_at = statement_timestamp() - interval '6 minutes'
          where attempt_id = $1
        `, [ids.initialAttempt]);
      });
      const retry = await inTransaction((transaction) => (
        readExpiredPublicationWorkflowHead(transaction, 'preview')
      ));
      expect(retry).toMatchObject({
        kind: 'eligible',
        recoveryAttemptCount: expectedCount,
      });
      if (retry?.kind !== 'eligible') throw new TypeError('Expected retry candidate');
      expect(await inTransaction((transaction) => (
        claimExpiredPublicationWorkflow(transaction, 'preview', retry)
      ))).toBe('claimed');
    }

    const exhausted = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (exhausted?.kind !== 'eligible') throw new TypeError('Expected exhausted candidate');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', exhausted)
    ))).toBe('exhausted');
  });

  it('recovers an interrupted Registry head before a later release advances', async () => {
    await seedPackageRelationPublication();
    const firstWorkflowRunId = `publication-${ids.initialAttempt}`;
    const service = createStepService();
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: firstWorkflowRunId,
    });
    const firstFence = { ...initialPublicationAddress(firstWorkflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(firstFence);
    await publishPreparedAssets(service, firstFence);
    const registry = await prepareRegistrySnapshotFixture({
      claimToken: ids.initialAttempt,
      claimedBy: `release-publication:${ids.initialAttempt}`,
    });

    const later = {
      publication: publicationFixtureUuid(0x310),
      decision: publicationFixtureUuid(0x311),
      submission: publicationFixtureUuid(0x312),
      release: publicationFixtureUuid(0x313),
      request: publicationFixtureUuid(0x314),
      document: publicationFixtureUuid(0x315),
      attempt: publicationFixtureUuid(0x316),
    } as const;
    const laterVersion = '1.1.0';
    const laterPlan = {
      ...buildPlanEnvelope,
      data: {
        ...buildPlanEnvelope.data,
        plannedReleaseId: later.release,
        sourceLineage: {
          ...buildPlanEnvelope.data.sourceLineage,
          releasePublicationId: later.publication,
          approvalDecisionId: later.decision,
          submissionId: later.submission,
          version: laterVersion,
        },
      },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        insert into workshop_release_publications (
          release_publication_id, approval_decision_id, submission_id,
          package_record_id, version, planned_release_id, input_envelope, input_hash
        ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
      `, [
        later.publication,
        later.decision,
        later.submission,
        ids.packageRecord,
        laterVersion,
        later.release,
        JSON.stringify(laterPlan),
        canonicalHash(laterPlan),
      ]);
    });
    const originalSource = registryReleaseSource().data;
    if (originalSource.kind !== 'release_published') {
      throw new TypeError('Expected Registry release source');
    }
    const laterRelease = {
      ...originalSource.release,
      version: laterVersion,
      releaseDocument: {
        ...originalSource.release.releaseDocument,
        pathname: `packages/${ids.packageRecord}/releases/${laterVersion}/release-document.json`,
        sha256: 'b'.repeat(64),
      },
    };
    const laterSource = registrySnapshotPublicationSourceCodec.encode({
      ...originalSource,
      releasePublicationId: later.publication,
      plannedReleaseId: later.release,
      release: laterRelease,
      targetPackage: {
        ...originalSource.targetPackage,
        releases: [laterRelease],
      },
    });
    await inTransaction((transaction) => registry.persistence.prepareRequest(transaction, {
      requestId: later.request,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: `release:${later.publication}`,
      sourceChangedAt: laterRelease.publishedAt,
      sourceEnvelope: laterSource,
      packageRecordId: ids.packageRecord,
      relatedPackageRecords: {
        [relationTargetPackageId]: relationTargetPackageRecordId,
      },
      releaseDocumentObjectId: later.document,
    }));
    const claimLater = () => inTransaction((transaction) => (
      registry.persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimedBy: `release-publication:${later.attempt}`,
        claimToken: later.attempt,
        leaseSeconds: 60,
        claimScope: 'release',
        expectedRequestId: later.request,
      })
    ));
    expect(await claimLater()).toMatchObject({
      status: 'busy', requestId: registryFixture.request,
    });
    await expireRegistryAndPublicationLeases();
    expect(await claimLater()).toMatchObject({
      status: 'busy', requestId: registryFixture.request,
    });

    const candidate = await inTransaction((transaction) => (
      readExpiredPublicationWorkflowHead(transaction, 'preview')
    ));
    if (candidate?.kind !== 'eligible') throw new TypeError('Expected expired first owner');
    expect(await inTransaction((transaction) => (
      claimExpiredPublicationWorkflow(transaction, 'preview', candidate)
    ))).toBe('claimed');
    const resumed = await inTransaction((transaction) => registry.persistence.claimNextRequest(
      transaction,
      {
        environment: 'preview',
        trustDomain: 'preview',
        claimedBy: `release-publication:${ids.initialAttempt}`,
        claimToken: ids.initialAttempt,
        leaseSeconds: 60,
        claimScope: 'release',
        expectedRequestId: registryFixture.request,
      },
    ));
    expect(resumed).toMatchObject({
      status: 'claimed', claim: { recovery: 'resumed' },
    });

    const failure = publicationAttemptLeaseExpiredFailureV1;
    const registryFailure = registryPublicationFailureCodec.encode({
      code: failure.code,
      phase: 'publish_objects',
      retryable: failure.retryable,
    });
    await inTransaction(async (transaction) => {
      const recorded = await createDrizzleWorkshopPublicationPersistence().recordFailure(
        transaction,
        {
          ...firstFence,
          failure,
          failedAt: new Date().toISOString(),
        },
      );
      expect(recorded).toMatchObject({ ok: true, value: { changed: true } });
      await registry.persistence.recordPreCasFailure(transaction, {
        ...registry.fence,
        failureEnvelope: registryFailure,
      });
    });
    expect(await readPublicationStatus(ids.publication)).toMatchObject({ status: 'failed' });
    expect(await claimLater()).toMatchObject({
      status: 'claimed', claim: { request: { requestId: later.request } },
    });
  });

  it('reads coherent publication state through pending, running and succeeded transitions', async () => {
    const readStatusSnapshot = (releasePublicationId: string) => createPublicationAdministrationReads(
      testDatabase.execute,
    ).readPublicationStatus(releasePublicationId, { environment: {} });
    const service = createStepService();
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'pending', attempts: [{ status: 'pending' }],
    });
    const workflowRunId = 'publication-status-snapshot';
    await service.registerAndClaimAttempt({
      releasePublicationId: ids.publication, attemptId: ids.initialAttempt, workflowRunId,
    });
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'running', executable: false, attempts: [{ status: 'running' }],
    });
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await service.buildAndPublishArtifact(fence);
    await publishPreparedAssets(service, fence);
    const persistence = createDrizzleWorkshopPublicationPersistence();
    await inTransaction(async transaction => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(read.code);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(lock.code);
      const release = projectPackageRelease(read.value, lock.value.publishedAt);
      const finalized = await persistence.finalizeReleasePostCas(transaction, { fence, release }, async () => null);
      if (!finalized.ok) throw new Error(finalized.code);
    });
    expect(await readStatusSnapshot(ids.publication)).toMatchObject({
      status: 'succeeded', executable: false, releaseId: ids.plannedRelease,
      attempts: [{ status: 'succeeded' }],
    });
  });

  it('lists only authorized active publication operations with a stable cursor', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence();
    const first = await readPublicationOperations();
    expect(first).toMatchObject({
      ok: true,
      value: {
        items: [{
          releasePublicationId: ids.publication,
          latestAttemptId: ids.initialAttempt,
          packageId,
          packageType: 'mod',
          status: 'pending',
          canRetry: true,
          failure: null,
        }],
      },
    });
    if (!first.ok) throw new TypeError('Expected publication operations');
    const firstDetail = await inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ));
    expect(firstDetail).toMatchObject({
      ok: true,
      value: {
        status: first.value.items[0]?.status,
        executable: first.value.items[0]?.canRetry,
        updatedAt: first.value.items[0]?.updatedAt,
      },
    });
    const dispatchService = createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: {
        async start() {
          throw new Error('Publication provider is temporarily unavailable');
        },
      },
      runTransaction: inTransaction,
    });
    await expect(dispatchService.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    const startFailed = await readPublicationOperations();
    expect(startFailed).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'failed',
          latestAttemptId: ids.initialAttempt,
          failure: { code: 'PUBLICATION_WORKFLOW_START_FAILED' },
        }],
      },
    });
    if (!startFailed.ok) throw new TypeError('Expected failed publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: startFailed.value.items[0]?.status,
        executable: startFailed.value.items[0]?.canRetry,
        updatedAt: startFailed.value.items[0]?.updatedAt,
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
    await testDatabase.database.exec('set session_replication_role = replica');
    let exactActivityUpdatedAt: string | null = null;
    try {
      const activity = await testDatabase.database.query<{ updated_at: string }>(`
        with timestamp_base as (
          select date_trunc('milliseconds', statement_timestamp()) as value
        ), publication_activity as (
          update workshop_release_publications
          set updated_at = timestamp_base.value + interval '100 microseconds'
          from timestamp_base
          where release_publication_id = $1
        )
        update workshop_publication_attempts
        set updated_at = timestamp_base.value + interval '900 microseconds'
        from timestamp_base
        where attempt_id = $2
        returning to_char(
          updated_at at time zone 'UTC',
          'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
        ) as updated_at
      `, [ids.publication, ids.retryAttempt]);
      exactActivityUpdatedAt = activity.rows[0]?.updated_at ?? null;
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }
    if (!exactActivityUpdatedAt) {
      throw new TypeError('Expected exact activity timestamp');
    }
    const retried = await readPublicationOperations();
    expect(retried).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          latestAttemptId: ids.retryAttempt,
          failure: null,
          updatedAt: exactActivityUpdatedAt,
        }],
      },
    });
    if (!retried.ok) throw new TypeError('Expected retried publication operation');
    const [operation] = retried.value.items;
    if (!operation) throw new TypeError('Expected one publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: operation.status,
        executable: operation.canRetry,
        updatedAt: operation.updatedAt,
      },
    });

    await expect(inTransaction((transaction) => publication.listOperations(
      transaction,
      {
        allowedPackageTypes: ['mod'],
        query: {
          packageType: 'all',
          cursor: {
            updatedAt: operation.updatedAt,
            releasePublicationId: operation.releasePublicationId,
          },
          limit: 1,
        },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
    await expect(inTransaction((transaction) => publication.claimAttempt(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        workflowRunId: 'publication-operation-list-running',
      },
    ))).resolves.toMatchObject({ ok: true, value: { status: 'acquired' } });
    const running = await readPublicationOperations();
    expect(running).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'running',
          latestAttemptId: ids.retryAttempt,
          canRetry: false,
        }],
      },
    });
    if (!running.ok) throw new TypeError('Expected running publication operation');
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: running.value.items[0]?.status,
        executable: running.value.items[0]?.canRetry,
        updatedAt: running.value.items[0]?.updatedAt,
      },
    });
    await expect(inTransaction((transaction) => publication.listOperations(
      transaction,
      {
        allowedPackageTypes: ['dlc'],
        query: { packageType: 'all', cursor: null, limit: 1 },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('fails list and detail closed when the aggregate fences another attempt', async () => {
    const services = createStepService();
    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-integration-invalid-review-fence',
    })).resolves.toEqual({ status: 'acquired', generation: 1 });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set active_attempt_id = $2
        where release_publication_id = $1
      `, [ids.publication, ids.retryAttempt]);
    });

    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });

    const error = await createPublicationAdministrationReads(
      testDatabase.execute,
    ).readPublicationStatus(ids.publication, { environment: {} }).catch((cause: unknown) => cause);
    expect(error).toMatchObject({ cause: expect.any(TypeError) });
    expect(projectWorkshopPublicationError(error)).toEqual({
      kind: 'WorkshopPublicationError', code: 'PUBLICATION_INPUT_INVALID',
      classification: 'source_integrity', retryable: false, phase: 'decode_status',
    });
  });

  it('fails closed when a canonical BuildPlan drifts from relational approval lineage', async () => {
    const publication = createDrizzleWorkshopPublicationPersistence();
    const driftedEnvelope = {
      ...buildPlanEnvelope,
      data: {
        ...buildPlanEnvelope.data,
        sourceLineage: {
          ...buildPlanEnvelope.data.sourceLineage,
          approvalDecisionId: ids.retryAttempt,
        },
      },
    };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb,
          input_hash = $3
        where release_publication_id = $1
      `, [
        ids.publication,
        JSON.stringify(driftedEnvelope),
        canonicalHash(driftedEnvelope),
      ]);
    });

    const result = await inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ));
    expect(result).toMatchObject({
      ok: false, code: 'data_integrity', cause: expect.any(TypeError),
    });
    if (result.ok) throw new Error('Expected invalid publication lineage');
    expect(() => unwrapPublicationPersistenceResult(result)).toThrow(
      expect.objectContaining({ cause: result.cause }),
    );
  });

  it('blocks manual retry until an active dispatch lease expires', async () => {
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const publication = createDrizzleWorkshopPublicationPersistence();
    const claim = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    expect(claim).not.toBeNull();

    const operations = await readPublicationOperations();
    expect(operations).toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          canRetry: false,
          retryAvailableAt: expect.any(String),
        }],
      },
    });
    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'pending',
        executable: false,
        retryAvailableAt: expect.any(String),
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set created_at = created_at - interval '10 seconds',
          dispatch_updated_at = statement_timestamp() - interval '2 seconds',
          dispatch_lease_expires_at = statement_timestamp() - interval '1 second'
        where attempt_id = $1
      `, [ids.initialAttempt]);
    });

    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('fences an acknowledged Workflow handoff before allowing supersession', async () => {
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const publication = createDrizzleWorkshopPublicationPersistence();

    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
    const claim = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    if (!claim) throw new TypeError('Expected publication dispatch claim');
    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      claim,
      'publication-integration-acknowledged-run',
    ))).resolves.toEqual({ status: 'acknowledged' });
    const [acknowledged] = (await testDatabase.database.query<{
      retry_available_at: string;
    }>(`
      select to_char(
        (dispatch_acknowledged_at + interval '30 seconds') at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) retry_available_at
      from workshop_publication_attempts
      where attempt_id = $1
    `, [ids.retryAttempt])).rows;
    if (!acknowledged) throw new TypeError('Expected acknowledged attempt');

    // Exact idempotency replay wins before retry fencing and never supersedes
    // its already-acknowledged attempt.
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.retryAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: false } });

    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'pending',
        executable: false,
        retryAvailableAt: acknowledged.retry_available_at,
      },
    });
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'pending',
          canRetry: false,
          retryAvailableAt: acknowledged.retry_available_at,
        }],
      },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.supersedingAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set dispatch_acknowledged_at = statement_timestamp() - interval '31 seconds'
        where attempt_id = $1
      `, [ids.retryAttempt]);
    });

    await expect(inTransaction((transaction) => publication.readStatus(
      transaction,
      ids.publication,
    ))).resolves.toMatchObject({
      ok: true,
      value: { status: 'pending', executable: true, retryAvailableAt: null },
    });
    await expect(inTransaction((transaction) => publication.registerManualRetry(
      transaction,
      {
        releasePublicationId: ids.publication,
        attemptId: ids.supersedingAttempt,
        initiatedByProfileId: ids.profile,
      },
    ))).resolves.toMatchObject({ ok: true, value: { changed: true } });
  });

  it('takes over an expired dispatch lease and fences duplicate provider runs', async () => {
    const dispatch = createDrizzleWorkshopWorkflowDispatchPersistence();
    const competingClaims = await Promise.all([
      inTransaction(
        (transaction) => dispatch.claimPublication(transaction, ids.publication),
      ),
      inTransaction(
        (transaction) => dispatch.claimPublication(transaction, ids.publication),
      ),
    ]);
    const [firstClaim] = competingClaims.filter((claim) => claim !== null);
    expect(competingClaims.filter((claim) => claim !== null)).toHaveLength(1);
    expect(firstClaim).toMatchObject({
      work: {
        kind: 'publication',
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
      },
    });
    if (!firstClaim) throw new TypeError('Expected one dispatch lease winner');

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set created_at = created_at - interval '10 seconds',
          dispatch_updated_at = statement_timestamp() - interval '2 seconds',
          dispatch_lease_expires_at = statement_timestamp() - interval '1 second'
        where attempt_id = $1
      `, [ids.initialAttempt]);
    });

    const takeover = await inTransaction(
      (transaction) => dispatch.claimPublication(transaction, ids.publication),
    );
    expect(takeover?.leaseToken).not.toBe(firstClaim.leaseToken);
    if (!takeover) throw new TypeError('Expected an expired dispatch lease takeover');
    await expect(testDatabase.database.query<{
      dispatch_attempt_count: number;
    }>(`
      select dispatch_attempt_count
      from workshop_publication_attempts
      where attempt_id = $1
    `, [ids.initialAttempt])).resolves.toMatchObject({
      rows: [{ dispatch_attempt_count: 2 }],
    });

    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      takeover,
      'publication-provider-run-winner',
    ))).resolves.toEqual({ status: 'acknowledged' });
    await expect(inTransaction((transaction) => dispatch.acknowledgePublication(
      transaction,
      firstClaim,
      'publication-provider-run-stale',
    ))).resolves.toEqual({ status: 'lost' });

    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(inTransaction((transaction) => publication.claimAttempt(transaction, {
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-provider-run-stale',
    }))).resolves.toEqual({ ok: false, code: 'fence_lost' });
    await expect(inTransaction((transaction) => publication.claimAttempt(transaction, {
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-provider-run-winner',
    }))).resolves.toMatchObject({
      ok: true,
      value: { status: 'acquired', lease: { generation: 1 } },
    });
  });

  it('records the Development publication boundary as a retryable start failure', async () => {
    const providerStarts: unknown[] = [];
    const service = createWorkshopWorkflowDispatchService({
      environment: 'development',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: {
        async start(work) {
          providerStarts.push(work);
          return { workflowRunId: 'publication-local-run' };
        },
      },
      runTransaction: inTransaction,
    });

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    expect(providerStarts).toEqual([]);

    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopPublicationPersistence().readStatus(
        transaction,
        ids.publication,
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        executable: true,
        attempts: [{
          status: 'failed',
          failure: {
            schemaVersion: 1,
            data: {
              code: 'PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED',
              classification: 'workflow_start',
              retryable: true,
            },
          },
        }],
      },
    });
  });

  it.each([
    {
      name: 'transient provider failure',
      expectedExecutable: true,
      expectedRetryable: true,
      start: async () => {
        throw new Error('private provider failure');
      },
    },
    {
      name: 'invalid provider response',
      expectedExecutable: false,
      expectedRetryable: false,
      start: async () => ({ workflowRunId: ' ' }),
    },
  ])('projects $name as a safe publication start failure', async ({
    expectedExecutable,
    expectedRetryable,
    start,
  }) => {
    const service = createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: { start },
      runTransaction: inTransaction,
    });

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    const publication = createDrizzleWorkshopPublicationPersistence();
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: 'failed',
          canRetry: expectedExecutable,
          failure: {
            code: 'PUBLICATION_WORKFLOW_START_FAILED',
            classification: 'workflow_start',
            retryable: expectedRetryable,
          },
        }],
      },
    });
    await expect(inTransaction((transaction) => (
      publication.readStatus(
        transaction,
        ids.publication,
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'failed',
        executable: expectedExecutable,
        attempts: [{
          status: 'failed',
          failure: {
            schemaVersion: 1,
            data: {
              code: 'PUBLICATION_WORKFLOW_START_FAILED',
              classification: 'workflow_start',
              retryable: expectedRetryable,
            },
          },
        }],
      },
    });
  });

  it('enumerates and reads only unverified asset work by stable object identity', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-asset-work'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await sealPublicationAssetLedger(facts, fence);

    const readWork = () => inTransaction((transaction) => (
      persistence.listUnverifiedAssetObjectIds(transaction, fence)
    ));
    const readTask = () => inTransaction((transaction) => (
      persistence.listAssetTasks(transaction, fence, [ids.assetObject])
    ));
    await expect(readWork()).resolves.toEqual({
      ok: true,
      value: {
        assetObjectCount: 1,
        objectIds: [ids.assetObject],
      },
    });
    const planned = await readTask();
    expect(planned).toMatchObject({
      ok: true,
      value: [{
        ledger: {
          objectId: ids.assetObject,
          status: 'planned',
          object: {
            kind: 'asset',
            assetId: facts.assetId,
            sha256: facts.metadata.sha256,
          },
        },
        source: {
          assetId: facts.assetId,
          pathname: facts.sourcePathname,
          etag: 'publication-asset-source-etag',
        },
      }],
    });
    if (!planned.ok || planned.value[0] === undefined) {
      throw new TypeError('Publication asset task was not planned');
    }
    const destinationUrl = publicationObjectUrl(
      planned.value[0].ledger.publicOrigin,
      planned.value[0].ledger.pathname,
    );
    const destination = {
      store: 'public' as const,
      url: destinationUrl,
      downloadUrl: getDownloadUrl(destinationUrl),
      etag: 'publication-asset-destination-etag',
      contentType: 'image/webp' as const,
    };
    // A shipped executor may have committed written before its verification
    // transaction. Keep that persisted recovery state reachable to the new owner.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set status = 'written', url = $2, download_url = $3, etag = $4,
          content_type = $5, written_at = statement_timestamp(),
          updated_at = statement_timestamp(), updated_by_attempt_id = $6,
          updated_by_generation = $7, updated_by_workflow_run_id = $8
        where object_id = $1
      `, [ids.assetObject, destination.url, destination.downloadUrl, destination.etag,
        destination.contentType, fence.attemptId, fence.generation, fence.workflowRunId]);
    });
    await expect(readWork()).resolves.toMatchObject({
      ok: true,
      value: { objectIds: [ids.assetObject] },
    });
    await expect(readTask()).resolves.toMatchObject({
      ok: true,
      value: [{ ledger: { status: 'written' } }],
    });

    await expect(inTransaction((transaction) => persistence.recordPublishedObject(
      transaction,
      {
        fence,
        objectId: ids.assetObject,
        destination,
      },
    ))).resolves.toMatchObject({
      ok: true,
      value: { status: 'verified' },
    });
    await expect(readWork()).resolves.toEqual({
      ok: true,
      value: { assetObjectCount: 1, objectIds: [] },
    });
    await expect(readTask()).resolves.toEqual({ ok: true, value: [] });
  });

  it('commits both object ledger transitions atomically and keeps exact replay fenced', async () => {
    const facts = await seedPublicationAsset();
    const service = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-atomic-object'), generation: 1 };
    await service.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await sealPublicationAssetLedger(facts, fence);
    const tasks = await inTransaction(transaction => persistence.listAssetTasks(transaction, fence, [ids.assetObject]));
    if (!tasks.ok || !tasks.value[0]) throw new Error('Expected planned asset');
    const url = publicationObjectUrl(tasks.value[0].ledger.publicOrigin, tasks.value[0].ledger.pathname);
    const record = { fence, objectId: ids.assetObject, destination: {
      store: 'public' as const, url, downloadUrl: getDownloadUrl(url),
      etag: 'atomic-object-etag', contentType: 'image/webp' as const,
    } };
    const invalidDestination = await inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, destination: { ...record.destination, url: 'invalid-object-url' },
    }));
    expect(invalidDestination).toMatchObject({
      ok: false, code: 'object_conflict', cause: { name: 'ZodError', issues: expect.any(Array) },
    });
    expect(() => unwrapPublicationPersistenceResult(invalidDestination)).toThrow(
      expect.objectContaining({ cause: expect.any(Error) }),
    );
    await expect(inTransaction(async transaction => {
      unwrapPublicationPersistenceResult(await persistence.recordPublishedObject(transaction, record));
      throw new Error('Lost commit');
    })).rejects.toThrow('Lost commit');
    await expect(inTransaction(transaction => persistence.listAssetTasks(transaction, fence, [ids.assetObject])))
      .resolves.toMatchObject({ ok: true, value: [{ ledger: { status: 'planned', destination: null } }] });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified', destination: record.destination } });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, record)))
      .resolves.toMatchObject({ ok: true, value: { status: 'verified' } });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, destination: { ...record.destination, etag: 'displaced-etag' },
    }))).resolves.toMatchObject({ ok: false, code: 'object_conflict' });
    await expect(inTransaction(transaction => persistence.recordPublishedObject(transaction, {
      ...record, fence: { ...fence, generation: fence.generation + 1 },
    }))).resolves.toMatchObject({ ok: false, code: 'fence_lost' });
  });

  it('releases a successful Submission private owner through the existing Asset GC lane', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const fence = { ...initialPublicationAddress('publication-integration-private-owner-release'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    await seedSucceededRegistryAuditEvidence();

    const completed = await inTransaction(async (transaction) => {
      const materialized = await persistence.materializeRelease(
        transaction,
        { fence, release },
      );
      if (!materialized.ok) {
        throw new Error(`Materialization failed: ${materialized.code}`);
      }
      const finalization = await persistence.completeFinalization(
        transaction,
        { fence, release },
      );
      if (!finalization.ok) {
        throw new Error(`Completion failed: ${finalization.code}`);
      }
      return finalization;
    });
    expect(completed).toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [expect.any(String)],
      },
    });
    await expect(inTransaction((transaction) => persistence.completeFinalization(
      transaction,
      { fence, release },
    ))).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: false,
        cleanupOutboxIds: [],
      },
    });

    const retained = await testDatabase.database.query<{
      reference_count: number;
      state: string;
      object_reference_count: number;
      quota_released: boolean;
      private_usage_bytes: number;
      private_allocation_count: number;
      outbox_count: number;
      outbox_id: string | null;
    }>(`
      select (
          select count(*)::int
          from workshop_submission_private_image_references
          where submission_id = $1
        ) reference_count,
        object.state,
        object.reference_count object_reference_count,
        object.quota_released_at is not null quota_released,
        usage.unpublished_private_blob_bytes::int private_usage_bytes,
        (
          select count(*)::int
          from workshop_unpublished_private_image_allocations
          where private_object_id = $2
        ) private_allocation_count,
        (
          select count(*)::int
          from workshop_cleanup_outbox
          where topic = 'asset_gc' and aggregate_id = $2
        ) outbox_count,
        (
          select outbox_id::text
          from workshop_cleanup_outbox
          where topic = 'asset_gc' and aggregate_id = $2
        ) outbox_id
      from workshop_private_image_objects object
      inner join workshop_profile_usage usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $2
    `, [ids.submission, ids.privateObject]);
    expect(retained.rows).toEqual([{
      reference_count: 0,
      state: 'pending_delete',
      object_reference_count: 0,
      quota_released: false,
      private_usage_bytes: facts.metadata.byteLength,
      private_allocation_count: 0,
      outbox_count: 1,
      outbox_id: completed.ok ? completed.value.cleanupOutboxIds[0] : null,
    }]);
    const reviewSubmission = await inTransaction((transaction) => (
      createDrizzleWorkshopReviewReadPersistence().readSubmission(
        transaction,
        ids.submission,
      )
    ));
    if (!reviewSubmission.ok) {
      throw new Error(`Review submission failed: ${reviewSubmission.code}`);
    }
    const reviewAsset = await inTransaction((transaction) => (
      createDrizzleWorkshopReviewAssetPersistence().readSubmissionAsset(
        transaction,
        reviewSubmission.value,
        facts.assetId,
      )
    ));
    if (!reviewAsset.ok) throw new Error(`Review asset failed: ${reviewAsset.code}`);
    expect(reviewAsset).toMatchObject({
      ok: true,
      value: {
        submissionId: ids.submission,
        assetId: facts.assetId,
        source: {
          kind: 'release_asset',
          access: 'public',
          releaseId: ids.plannedRelease,
          blobId: facts.metadata.blobId,
          sha256: facts.metadata.sha256,
          byteLength: facts.metadata.byteLength,
        },
      },
    });
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
        transaction,
        {
          actor,
          environment: 'preview',
          draftId: ids.draft,
          assetId: facts.assetId,
        },
      )
    ))).resolves.toMatchObject({
      ok: true,
      value: {
        store: 'public',
        blobId: facts.metadata.blobId,
        sha256: facts.metadata.sha256,
        byteLength: facts.metadata.byteLength,
      },
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set blur_data_url = 'data:image/webp;base64,AAAB'
        where release_publication_id = $1 and asset_id = $2
      `, [ids.publication, ids.asset]);
    });
    await expect(inTransaction((transaction) => (
      createDrizzleWorkshopImagePreviewPersistence().getDraftAssetPreviewDescriptor(
        transaction,
        {
          actor,
          environment: 'preview',
          draftId: ids.draft,
          assetId: facts.assetId,
        },
      )
    ))).resolves.toEqual({ ok: false, code: 'ASSET_NOT_FOUND' });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set blur_data_url = $3
        where release_publication_id = $1 and asset_id = $2
      `, [ids.publication, ids.asset, facts.metadata.blurDataURL]);
    });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        delete from workshop_cleanup_outbox
        where topic = 'asset_gc' and aggregate_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        update workshop_private_image_objects
        set state = 'active', reference_count = 1,
          unreferenced_at = null, pending_delete_at = null,
          delete_next_attempt_at = null, updated_at = statement_timestamp()
        where private_object_id = $1
      `, [ids.privateObject]);
      await testDatabase.database.query(`
        insert into workshop_submission_private_image_references (
          submission_id, asset_id, private_object_id, blob_id
        ) values ($1, $2, $3, $4)
      `, [ids.submission, ids.asset, ids.privateObject, facts.metadata.blobId]);
    });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_package_version_workflows
        set status = 'approved', completed_at = null
        where work_item_id = '${ids.workItem}';
        update workshop_publication_attempts
        set status = 'running', finished_at = null
        where attempt_id = '${ids.initialAttempt}';
        update workshop_release_publications as publication
        set status = 'running',
          active_attempt_id = attempt.attempt_id,
          active_workflow_run_id = attempt.workflow_run_id,
          lease_acquired_at = attempt.lease_acquired_at,
          lease_renewed_at = attempt.lease_renewed_at,
          lease_expires_at = attempt.lease_expires_at
        from workshop_publication_attempts as attempt
        where publication.release_publication_id = '${ids.publication}'
          and attempt.attempt_id = '${ids.initialAttempt}';
      `);
    });
    await expect(testDatabase.database.exec(`
      begin;
      update workshop_package_version_workflows
      set status = 'published', completed_at = statement_timestamp()
      where work_item_id = '${ids.workItem}';
      update workshop_release_publications
      set status = 'succeeded',
        active_attempt_id = null,
        active_workflow_run_id = null,
        lease_acquired_at = null,
        lease_renewed_at = null,
        lease_expires_at = null
      where release_publication_id = '${ids.publication}';
      update workshop_publication_attempts
      set status = 'succeeded', finished_at = statement_timestamp()
      where attempt_id = '${ids.initialAttempt}';
      commit;
    `)).rejects.toThrow(
      'Succeeded Workshop publication requires settled Submission private assets',
    );
  });

  it('retains Submission private assets while publication is pending or failed', async () => {
    const facts = await seedPublicationAsset();
    const services = createStepService(
      [ids.assetObject, ids.artifactObject, ids.build],
      { pathname: facts.sourcePathname, bytes: facts.sourceBytes },
    );
    const readRetention = () => testDatabase.database.query<{
      reference_count: number;
      object_reference_count: number;
      object_state: string;
      private_usage_bytes: number;
      private_allocation_count: number;
      gc_outbox_count: number;
    }>(`
      select (
          select count(*)::int
          from workshop_submission_private_image_references
          where submission_id = $1
        ) reference_count,
        object.reference_count object_reference_count,
        object.state object_state,
        usage.unpublished_private_blob_bytes::int private_usage_bytes,
        (
          select count(*)::int
          from workshop_unpublished_private_image_allocations
          where private_object_id = $2
        ) private_allocation_count,
        (
          select count(*)::int
          from workshop_cleanup_outbox
          where topic = 'asset_gc' and aggregate_id = $2
        ) gc_outbox_count
      from workshop_private_image_objects object
      inner join workshop_profile_usage usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $2
    `, [ids.submission, ids.privateObject]);
    const retained = [{
      reference_count: 1,
      object_reference_count: 1,
      object_state: 'active',
      private_usage_bytes: facts.metadata.byteLength,
      private_allocation_count: 1,
      gc_outbox_count: 0,
    }];
    await expect(readRetention()).resolves.toMatchObject({ rows: retained });

    const workflowRunId = 'publication-integration-private-owner-failed';
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.recordExecutionFailure({
      address: {
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        generation: 1,
        workflowRunId,
      },
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication failed before a trusted public release existed',
      },
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(readRetention()).resolves.toMatchObject({ rows: retained });
  });

  it('keeps the PostgreSQL release asset pathname CHECK in parity with the public builder', async () => {
    const facts = await seedPublicationAsset();
    const fence = { ...initialPublicationAddress('publication-pathname-parity'), generation: 1 };
    await expect(createStepService().registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    await sealPublicationAssetLedger(facts, fence);
    const canonicalPathname = buildReleaseImageBlobPathname({
      packageRecordId: ids.packageRecord,
      version: draft.version,
      sha256: facts.metadata.sha256,
    });
    await expect(testDatabase.database.query<{ pathname: string }>(`
      select pathname
      from workshop_release_publication_objects
      where object_id = $1
    `, [ids.assetObject])).resolves.toMatchObject({
      rows: [{ pathname: canonicalPathname }],
    });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      for (const pathname of [
        canonicalPathname.replace(ids.packageRecord, relationTargetPackageRecordId),
        canonicalPathname.replace(`/releases/${draft.version}/`, '/releases/9.0.0/'),
        canonicalPathname.replace(facts.metadata.sha256, 'a'.repeat(64)),
      ]) {
        await expect(testDatabase.database.query(`
          update workshop_release_publication_objects
          set pathname = $2
          where object_id = $1
        `, [ids.assetObject, pathname])).rejects.toThrow(
          'workshop_release_publication_objects_pathname',
        );
      }
    });
  });

  it('blocks Registry preparation after the MOD owner is banned', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: true,
      value: { state: 'eligible' },
    });

    await testDatabase.database.query(`
      update workshop_publisher_profiles
      set status = 'banned', updated_at = statement_timestamp()
      where profile_id = $1
    `, [ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });
  });

  it('blocks Registry preparation after a dependency package is withdrawn', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    await testDatabase.database.query(`
      update workshop_packages
      set deleted_at = statement_timestamp(),
        deleted_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp(),
        updated_at = statement_timestamp()
      where package_record_id = $1
    `, [relationTargetPackageRecordId, ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });
  });

  it('requires one current non-yanked release inside every frozen dependency range', async () => {
    const fixture = await prepareCurrentEligibilityFixture();
    const [{ release_id: onlyReleaseId }] = (await testDatabase.database.query<{
      release_id: string;
    }>(`
      select release_id
      from workshop_package_releases
      where package_record_id = $1
    `, [relationTargetPackageRecordId])).rows;
    expect(onlyReleaseId).toBeDefined();
    await testDatabase.database.query(`
      update workshop_package_releases
      set yanked_at = statement_timestamp(),
        yanked_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp()
      where release_id = $1
    `, [onlyReleaseId, ids.profile]);

    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: false,
      code: 'state_conflict',
    });

    await seedRelationTargetRelease('1.9.0', 0x220);
    await expect(readCurrentEligibility(fixture)).resolves.toEqual({
      ok: true,
      value: { state: 'eligible' },
    });
  });

  it('keeps a prepared Registry snapshot building when eligibility drifts before seal', async () => {
    const publication = await prepareCurrentEligibilityFixture();
    const registry = await prepareRegistrySnapshotFixture();
    await testDatabase.database.query(`
      update workshop_package_releases
      set yanked_at = statement_timestamp(),
        yanked_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = statement_timestamp()
      where package_record_id = $1
    `, [relationTargetPackageRecordId, ids.profile]);

    await expect(inTransaction(async (transaction) => {
      const read = await publication.persistence.readFinalization(
        transaction,
        publication.fence,
      );
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const eligibility = await publication.persistence.lockCurrentEligibility(
        transaction,
        publication.fence,
        read.value,
      );
      if (!eligibility.ok) {
        throw new Error('Publication eligibility changed before Registry seal');
      }
      await registry.persistence.recordSnapshotReady(transaction, {
        fence: registry.fence,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
    })).rejects.toThrow('Publication eligibility changed before Registry seal');

    await expect(inTransaction((transaction) => registry.persistence.readSnapshot(
      transaction,
      registryFixture.snapshot,
    ))).resolves.toMatchObject({
      status: 'building',
      descriptor: null,
    });
  });

  it('rolls Registry ready back with its eligibility lock transaction', async () => {
    const publication = await prepareCurrentEligibilityFixture();
    const registry = await prepareRegistrySnapshotFixture();

    await expect(inTransaction(async (transaction) => {
      const read = await publication.persistence.readFinalization(
        transaction,
        publication.fence,
      );
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const eligibility = await publication.persistence.lockCurrentEligibility(
        transaction,
        publication.fence,
        read.value,
      );
      if (!eligibility.ok) throw new Error(`Eligibility lock failed: ${eligibility.code}`);
      await registry.persistence.recordSnapshotReady(transaction, {
        fence: registry.fence,
        snapshotId: registryFixture.snapshot,
        descriptorEnvelope: registry.descriptor,
      });
      throw new Error('injected post-seal transaction failure');
    })).rejects.toThrow('injected post-seal transaction failure');

    await expect(inTransaction((transaction) => registry.persistence.readSnapshot(
      transaction,
      registryFixture.snapshot,
    ))).resolves.toMatchObject({
      status: 'building',
      descriptor: null,
    });
  });


  it.each(['object', 'submission'] as const)(
    'retains finalization %s decode causes and the non-retryable integrity boundary',
    async (source) => {
      const services = createStepService();
      const persistence = createDrizzleWorkshopPublicationPersistence();
      const workflowRunId = `publication-invalid-${source}`;
      const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
      await services.registerAndClaimAttempt({
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        workflowRunId,
      });
      await services.buildAndPublishArtifact(fence);
      await publishPreparedAssets(services, fence);
      const release = await inTransaction(async (transaction) => {
        const read = unwrapPublicationPersistenceResult(await persistence.readFinalization(transaction, fence));
        const lock = unwrapPublicationPersistenceResult(await persistence.lockFinalization(transaction, fence, read));
        return projectPackageRelease(read, lock.publishedAt);
      });
      const submissionCause = new TypeError('Frozen submission schema is not supported');
      if (source === 'object') {
        await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
          update workshop_release_publication_objects set url = 'invalid-object-url'
          where release_publication_id = $1
        `, [ids.publication]));
      } else {
        // Simulate a reader rejecting a formerly supported frozen submission.
        vi.spyOn(submissionContentCodec.decodedSchema, 'parse').mockImplementationOnce(() => {
          throw submissionCause;
        });
      }
      const ownerError = await inTransaction(async (transaction) => {
        const result = await persistence.finalizeReleasePostCas(
          transaction, { fence, release }, async () => null,
        );
        expect(result).toMatchObject({ ok: false, code: 'data_integrity', cause: expect.any(Error) });
        return unwrapPublicationPersistenceResult(result);
      }).catch((error: unknown) => error);
      expect(ownerError).toMatchObject({
        cause: source === 'submission'
          ? submissionCause
          : { name: 'ZodError', issues: expect.any(Array) },
      });
      if (source === 'submission') expect((ownerError as Error).cause).toBe(submissionCause);
      expect(projectWorkshopPublicationError(ownerError)).toMatchObject({
        classification: 'source_integrity', retryable: false,
      });
      expect((await testDatabase.database.query<{ count: number }>(
        'select count(*)::int count from workshop_package_releases where release_publication_id = $1',
        [ids.publication],
      )).rows).toEqual([{ count: 0 }]);
      expect((await testDatabase.database.query<{ status: string }>(
        'select status from workshop_release_publications where release_publication_id = $1',
        [ids.publication],
      )).rows).toEqual([{ status: 'running' }]);
    },
  );

  it('materializes the exact release before atomically completing success state', async () => {
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const workflowRunId = 'publication-integration-run-registry-cas';
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    const record = { fence, release } as const;

    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      {
        fence,
        release: {
          ...release,
          artifact: { ...release.artifact, etag: 'different-immutable-etag' },
        },
      },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });

    await expect(inTransaction(transaction => persistence.finalizeReleasePostCas(
      transaction, record, async () => { throw new Error('Registry finalization failed'); },
    ))).rejects.toThrow('Registry finalization failed');
    expect((await testDatabase.database.query<{ count: number }>(
      'select count(*)::int count from workshop_package_releases where release_publication_id = $1',
      [ids.publication],
    )).rows).toEqual([{ count: 0 }]);

    await testDatabase.database.exec(`
      create function workshop_test_reject_attempt_success() returns trigger
      language plpgsql as $$
      begin
        raise exception 'injected attempt completion failure';
      end;
      $$;
      create trigger workshop_test_reject_attempt_success
      before update of status on workshop_publication_attempts
      for each row when (new.status = 'succeeded')
      execute function workshop_test_reject_attempt_success();
    `);
    await expect(inTransaction(async (transaction) => {
      const finalized = await persistence.finalizeReleasePostCas(transaction, record, async () => {
        // Registry can observe the materialized release, while core success is
        // withheld until its ledger mutation has completed.
        expect(await persistence.readStatus(transaction, ids.publication)).toMatchObject({
          ok: true, value: { status: 'running', releaseId: ids.plannedRelease },
        });
        return null;
      });
      if (!finalized.ok) throw new Error(`Completion failed: ${finalized.code}`);
      return finalized.value;
    })).rejects.toThrow();
    const rolledBack = await testDatabase.database.query<{
      publication_status: string;
      attempt_status: string;
      workflow_status: string;
      first_published_at: Date | null;
      release_count: number;
    }>(`
      select publication.status publication_status,
        attempt.status attempt_status,
        workflow.status workflow_status,
        package.first_published_at,
        (select count(*)::int from workshop_package_releases
          where release_publication_id = $1) release_count
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.attempt_id = publication.active_attempt_id
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_packages package
        on package.package_record_id = publication.package_record_id
      where publication.release_publication_id = $1
    `, [ids.publication]);
    expect(rolledBack.rows).toEqual([{
      publication_status: 'running',
      attempt_status: 'running',
      workflow_status: 'approved',
      first_published_at: null,
      release_count: 0,
    }]);
    await testDatabase.database.exec(`
      drop trigger workshop_test_reject_attempt_success
        on workshop_publication_attempts;
      drop function workshop_test_reject_attempt_success();
    `);

    await expect(inTransaction(async (transaction) => {
      const finalized = await persistence.finalizeReleasePostCas(transaction, record, () => (
        persistence.readStatus(transaction, ids.publication)
      ));
      if (!finalized.ok) throw new Error(`Completion failed: ${finalized.code}`);
      return {
        materialized: finalized.value.materialized,
        statusBeforeCompletion: finalized.value.registry,
        completed: finalized.value.completed,
      };
    })).resolves.toEqual({
      materialized: { releaseId: ids.plannedRelease, changed: true },
      statusBeforeCompletion: expect.objectContaining({
        ok: true,
        value: expect.objectContaining({
          status: 'running',
          releaseId: ids.plannedRelease,
        }),
      }),
      completed: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      record,
    ))).resolves.toEqual({
      ok: true,
      value: { releaseId: ids.plannedRelease, changed: false },
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      {
        fence,
        release: {
          ...release,
          artifact: { ...release.artifact, etag: 'different-immutable-etag' },
        },
      },
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
    await expect(inTransaction((transaction) => persistence.completeFinalization(
      transaction,
      record,
    ))).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: false,
        cleanupOutboxIds: [],
      },
    });
    await expect(inTransaction(transaction => persistence.finalizeReleasePostCas(
      transaction, record, async () => 'registry-already-finalized',
    ))).resolves.toEqual({
      ok: true,
      value: {
        materialized: { releaseId: ids.plannedRelease, changed: false },
        registry: 'registry-already-finalized',
        completed: { releaseId: ids.plannedRelease, changed: false, cleanupOutboxIds: [] },
      },
    });
    await expect(inTransaction((transaction) => persistence.listOperations(
      transaction,
      {
        allowedPackageTypes: ['mod'],
        query: { packageType: 'all', cursor: null, limit: 20 },
      },
    ))).resolves.toMatchObject({ ok: true, value: { items: [] } });
  });

  it('finalizes a frozen package relation after its target is withdrawn', async () => {
    await seedPackageRelationPublication();
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const workflowRunId = 'publication-integration-run-withdrawn-relation-target';
    const fence = { ...initialPublicationAddress(workflowRunId), generation: 1 };
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);

    const [{ deleted_at: targetDeletedAt }] = (await testDatabase.database.query<{
      deleted_at: Date;
    }>(`
      with transition as (
        select package_record_id,
          greatest(
            statement_timestamp(),
            availability_updated_at + interval '1 millisecond',
            updated_at + interval '1 millisecond'
          ) occurred_at
        from workshop_packages
        where package_record_id = $1
      )
      update workshop_packages package
      set deleted_at = transition.occurred_at,
        deleted_by_profile_id = $2,
        availability_revision = availability_revision + 1,
        availability_updated_at = transition.occurred_at,
        updated_at = transition.occurred_at
      from transition
      where package.package_record_id = transition.package_record_id
      returning package.deleted_at
    `, [relationTargetPackageRecordId, ids.profile])).rows;

    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, fence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      expect(read.value.relationPackageRecords).toEqual({
        [relationTargetPackageId]: relationTargetPackageRecordId,
      });
      const lock = await persistence.lockFinalization(transaction, fence, read.value);
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    expect(release.relations).toEqual([{
      relationKind: 'dependency',
      targetKind: 'package',
      targetId: relationTargetPackageId,
      targetPackageRecordId: relationTargetPackageRecordId,
      versionRange: '^1.0.0',
    }]);
    const record = { fence, release } as const;

    const sourceDeletedAt = nextMillisecond(release.publishedAt);
    const sourceRestoredAt = nextMillisecond(sourceDeletedAt);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_packages
        set first_published_at = $2,
          deleted_at = $3,
          deleted_by_profile_id = $4,
          availability_revision = availability_revision + 1,
          availability_updated_at = $3,
          updated_at = $3
        where package_record_id = $1
      `, [ids.packageRecord, new Date(release.publishedAt), sourceDeletedAt, ids.profile]);
    });
    await expect(inTransaction((transaction) => persistence.materializeRelease(
      transaction,
      record,
    ))).resolves.toEqual({ ok: false, code: 'state_conflict' });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_packages
        set deleted_at = null,
          deleted_by_profile_id = null,
          availability_revision = availability_revision + 1,
          availability_updated_at = $2,
          updated_at = $2
        where package_record_id = $1
      `, [ids.packageRecord, sourceRestoredAt]);
    });

    await expect(inTransaction(async (transaction) => {
      const materialized = await persistence.materializeRelease(transaction, record);
      if (!materialized.ok) throw new Error(`Materialization failed: ${materialized.code}`);
      const completed = await persistence.completeFinalization(transaction, record);
      if (!completed.ok) throw new Error(`Completion failed: ${completed.code}`);
      return { materialized: materialized.value, completed: completed.value };
    })).resolves.toEqual({
      materialized: { releaseId: ids.plannedRelease, changed: true },
      completed: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });

    const finalized = await testDatabase.database.query<{
      source_first_published_at: Date;
      source_updated_at: Date;
      target_deleted_at: Date;
      target_id: string;
      target_package_record_id: string;
    }>(`
      select source.first_published_at source_first_published_at,
        source.updated_at source_updated_at,
        target.deleted_at target_deleted_at,
        relation.target_id,
        relation.target_package_record_id
      from workshop_package_releases release
      inner join workshop_packages source
        on source.package_record_id = release.package_record_id
      inner join workshop_package_release_relations relation
        on relation.release_id = release.release_id
      inner join workshop_packages target
        on target.package_record_id = relation.target_package_record_id
      where release.release_id = $1
    `, [ids.plannedRelease]);
    expect(finalized.rows).toEqual([{
      source_first_published_at: new Date(release.publishedAt),
      source_updated_at: sourceRestoredAt,
      target_deleted_at: targetDeletedAt,
      target_id: relationTargetPackageId,
      target_package_record_id: relationTargetPackageRecordId,
    }]);
  });

  it('finalizes from frozen publication facts after manual retry takeover', async () => {
    const services = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    const initialWorkflowRunId = 'publication-integration-run-post-cas-repair';
    const initialFence = { ...initialPublicationAddress(initialWorkflowRunId), generation: 1 };
    await services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: initialWorkflowRunId,
    });
    await services.buildAndPublishArtifact(initialFence);
    await publishPreparedAssets(services, initialFence);
    const release = await inTransaction(async (transaction) => {
      const read = await persistence.readFinalization(transaction, initialFence);
      if (!read.ok) throw new Error(`Finalization read failed: ${read.code}`);
      const lock = await persistence.lockFinalization(
        transaction,
        initialFence,
        read.value,
      );
      if (!lock.ok) throw new Error(`Finalization lock failed: ${lock.code}`);
      return projectPackageRelease(read.value, lock.value.publishedAt);
    });
    const retryWorkflowRunId = 'publication-integration-run-post-cas-takeover';
    const retryFence = {
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      generation: 2,
      workflowRunId: retryWorkflowRunId,
    } as const;
    await services.recordExecutionFailure({
      address: initialFence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure',
      },
    });
    await inTransaction((transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ));
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryWorkflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    await expect(inTransaction(async (transaction) => {
      const first = await persistence.materializeRelease(transaction, {
        fence: retryFence,
        release,
      });
      expect(first).toEqual({
        ok: true,
        value: { releaseId: ids.plannedRelease, changed: true },
      });
      const replay = await persistence.materializeRelease(transaction, {
        fence: retryFence,
        release,
      });
      expect(replay).toEqual({
        ok: true,
        value: { releaseId: ids.plannedRelease, changed: false },
      });
      return persistence.completeFinalization(transaction, {
        fence: retryFence,
        release,
      });
    })).resolves.toEqual({
      ok: true,
      value: {
        releaseId: ids.plannedRelease,
        changed: true,
        cleanupOutboxIds: [],
      },
    });
    const persisted = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      attempt_status: string;
      attempt_finished_after_release: boolean;
      workflow_completed_after_release: boolean;
      publication_updated_after_release: boolean;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        attempt.status attempt_status,
        attempt.finished_at > release.published_at attempt_finished_after_release,
        workflow.completed_at > release.published_at workflow_completed_after_release,
        publication.updated_at > release.published_at publication_updated_after_release
      from workshop_release_publications publication
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
        and attempt.attempt_id = $2
      inner join workshop_package_releases release
        on release.release_publication_id = publication.release_publication_id
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      where publication.release_publication_id = $1
    `, [ids.publication, ids.retryAttempt]);
    expect(persisted.rows).toEqual([{
      publication_status: 'succeeded',
      workflow_status: 'published',
      attempt_status: 'succeeded',
      attempt_finished_after_release: true,
      workflow_completed_after_release: true,
      publication_updated_after_release: true,
    }]);
    for (const replacement of [
      'release.published_at - interval \'1 second\'',
      'attempt.finished_at + interval \'1 second\'',
    ]) {
      await expect(testDatabase.database.query(`
        update workshop_package_version_workflows workflow
        set completed_at = ${replacement}
        from workshop_release_publications publication
        inner join workshop_package_releases release
          on release.release_publication_id = publication.release_publication_id
        inner join workshop_publication_attempts attempt
          on attempt.release_publication_id = publication.release_publication_id
          and attempt.attempt_id = $2
        where workflow.work_item_id = $3
          and publication.release_publication_id = $1
      `, [ids.publication, ids.retryAttempt, ids.workItem])).rejects.toMatchObject({
        code: '23514',
      });
    }
    const preserved = await testDatabase.database.query<{
      workflow_completed_after_release: boolean;
      workflow_completed_no_later_than_attempt: boolean;
    }>(`
      select workflow.completed_at > release.published_at
          workflow_completed_after_release,
        workflow.completed_at <= attempt.finished_at
          workflow_completed_no_later_than_attempt
      from workshop_package_version_workflows workflow
      inner join workshop_release_publications publication
        on publication.submission_id = $4
      inner join workshop_package_releases release
        on release.release_publication_id = publication.release_publication_id
      inner join workshop_publication_attempts attempt
        on attempt.release_publication_id = publication.release_publication_id
        and attempt.attempt_id = $2
      where workflow.work_item_id = $3
        and publication.release_publication_id = $1
    `, [ids.publication, ids.retryAttempt, ids.workItem, ids.submission]);
    expect(preserved.rows).toEqual([{
      workflow_completed_after_release: true,
      workflow_completed_no_later_than_attempt: true,
    }]);
  });

  it('keeps workflow lifecycle atomic across failure and manual retry', async () => {
    const services = createStepService();
    const initialQuota = await readUnpublishedQuotaState();
    expect(initialQuota).toEqual({
      unpublished_content_bytes: canonicalBytes(submissionEnvelope),
      unpublished_private_blob_bytes: 0,
      allocation_count: 1,
      private_allocation_count: 0,
      private_object_quota_released: null,
    });
    const claimed = await services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId: 'publication-integration-run-failed',
    });
    expect(claimed).toEqual({ status: 'acquired', generation: 1 });
    await services.recordExecutionFailure({
      address: {
        releasePublicationId: ids.publication,
        attemptId: ids.initialAttempt,
        generation: 1,
        workflowRunId: 'publication-integration-run-failed',
      },
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure',
      },
    });
    const failed = await readPublicationStatus(ids.publication);
    expect(failed).toMatchObject({ status: 'failed', executable: true });
    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: 'publication-integration-run-retry',
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    const lifecycle = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      failed_attempt_status: string;
      retry_attempt_status: string;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        failed.status failed_attempt_status,
        retry.status retry_attempt_status
      from workshop_release_publications publication
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_publication_attempts failed
        on failed.attempt_id = $2
      inner join workshop_publication_attempts retry
        on retry.attempt_id = $3
      where publication.release_publication_id = $1
    `, [ids.publication, ids.initialAttempt, ids.retryAttempt]);
    expect(lifecycle.rows).toEqual([{
      publication_status: 'running',
      workflow_status: 'approved',
      failed_attempt_status: 'failed',
      retry_attempt_status: 'running',
    }]);
    await expect(readUnpublishedQuotaState()).resolves.toEqual(initialQuota);
  });

  it.each([1, 2] as const)('resumes a historical sealed Manifest v%s after the private upload fails', async (version) => {
    // Model the persisted history before this repair, including v2 output under
    // the original v1 profile. The matching ZIP bytes have independent golden coverage.
    const { openingPresets: _presets, ordering, ...legacyContent } = submissionEnvelope.data;
    const { openingPresetOrder: _order, ...legacyOrdering } = ordering;
    void _presets;
    void _order;
    const content = version === 1
      ? submissionContentEnvelopeSchemaV1.parse({ schemaVersion: 1, data: { ...legacyContent, ordering: legacyOrdering } })
      : submissionEnvelope;
    const historicalContentHash = canonicalHash(content);
    const plan = {
      ...buildPlanEnvelope,
      schemaVersion: 1 as const,
      data: { ...buildPlanEnvelope.data, sourceLineage: { ...sourceLineage, contentHash: historicalContentHash } },
    };
    publicationBuildPlanEnvelopeSchemaV1.parse(plan);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_validation_runs set submission_candidate_envelope = $1::jsonb,
          submission_content_hash = $2, submission_payload_bytes = $3 where validation_run_id = $4
      `, [JSON.stringify(content), historicalContentHash, canonicalBytes(content), ids.validationRun]);
      await testDatabase.database.query(`update workshop_submissions set content_hash = $1 where submission_id = $2`, [historicalContentHash, ids.submission]);
      await testDatabase.database.query(`update workshop_release_publications set input_envelope = $1::jsonb, input_hash = $2 where release_publication_id = $3`, [JSON.stringify(plan), canonicalHash(plan), ids.publication]);
    });

    let writes = 0;
    const services = createStepService([ids.artifactObject, ids.build, publicationFixtureUuid(0x421)], undefined, () => {
      writes += 1;
      if (writes === 1) throw new Error('Interrupted private upload after sealing');
    });
    const initialFence = { ...initialPublicationAddress('historical-sealed-upload'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(initialFence.workflowRunId));
    await expect(services.buildAndPublishArtifact(initialFence)).rejects.toThrow();
    expect(writes).toBe(1);

    const persisted = await testDatabase.database.query<{ build_envelope: unknown }>(`select build_envelope from workshop_publication_builds where release_publication_id = $1`, [ids.publication]);
    const current = z.object({ data: z.unknown() }).parse(persisted.rows[0]?.build_envelope);
    const historicalWire = { schemaVersion: version, data: current.data };
    const historicalBuild = (version === 1 ? publicationBuildEnvelopeSchemaV1 : publicationBuildEnvelopeSchemaV2).parse(historicalWire);
    expect(historicalBuild.data.signedManifest.manifest.schemaVersion).toBe(version);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`update workshop_publication_builds set build_envelope = $1::jsonb, build_hash = $2 where release_publication_id = $3`, [JSON.stringify(historicalWire), canonicalHash(historicalWire), ids.publication]);
    });
    const readIdentity = () => testDatabase.database.query(`
      select build.build_id, build.build_hash, build.build_envelope, object.object_id,
        object.pathname, object.object_inventory_hash, object.sha256, object.byte_length
      from workshop_publication_builds build join workshop_release_publication_objects object
        on object.object_id = build.artifact_object_id where build.release_publication_id = $1
    `, [ids.publication]);
    const originalIdentity = await readIdentity();
    expect(originalIdentity.rows).toHaveLength(1);
    const incomplete = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence().readSealedBuild(transaction, initialFence));
    expect(incomplete).toMatchObject({ ok: true, value: { artifact: { status: 'planned' } } });
    await services.recordExecutionFailure({ address: initialFence, failure: {
      code: 'PUBLICATION_TEST_FAILURE', classification: 'infrastructure', retryable: true,
      safeMessage: 'Private artifact upload was interrupted after sealing',
    } });
    await inTransaction((transaction) => registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      }));
    const retryFence = { ...initialFence, attemptId: ids.retryAttempt, generation: 2, workflowRunId: 'historical-sealed-upload-retry' };
    await expect(services.registerAndClaimAttempt({ releasePublicationId: ids.publication, attemptId: ids.retryAttempt, workflowRunId: retryFence.workflowRunId })).resolves.toMatchObject({ status: 'acquired', generation: 2 });
    await expect(services.buildAndPublishArtifact(retryFence)).resolves.toMatchObject({
      artifactSha256: historicalBuild.data.artifact.sha256,
      byteLength: historicalBuild.data.artifact.byteLength,
    });
    expect(writes).toBe(2);
    expect(await readIdentity()).toEqual(originalIdentity);
    const completed = await inTransaction((transaction) => createDrizzleWorkshopPublicationPersistence().readSealedBuild(transaction, retryFence));
    expect(completed).toMatchObject({ ok: true, value: { artifact: { status: 'verified' } } });
  });

  it('reuses the first complete build and object identity on a later manual retry', async () => {
    const facts = await seedPublicationAsset();
    let privatePutCount = 0;
    let cryptoResolveCount = 0;
    const services = createStepService([
      ids.assetObject,
      ids.artifactObject,
      ids.build,
      publicationFixtureUuid(0x401),
      publicationFixtureUuid(0x402),
      publicationFixtureUuid(0x403),
    ], {
      pathname: facts.sourcePathname,
      bytes: facts.sourceBytes,
    }, () => {
      privatePutCount += 1;
    }, () => {
      cryptoResolveCount += 1;
    });
    const initialFence = { ...initialPublicationAddress('publication-integration-artifact-failed'), generation: 1 };
    await expect(services.registerAndClaimAttempt(initialPublicationAddress(initialFence.workflowRunId))).resolves.toEqual({ status: 'acquired', generation: 1 });
    const initialArtifact = await services.buildAndPublishArtifact(initialFence);
    expect(privatePutCount).toBe(1);
    expect(cryptoResolveCount).toBe(1);
    const readPersistedIdentity = () => testDatabase.database.query<{
      object_id: string;
      ordinal: number;
      pathname: string;
      object_inventory_hash: string;
      artifact_sha256: string;
      artifact_byte_length: number;
      build_id: string;
      build_hash: string;
    }>(`
      select object.object_id,
        object.ordinal,
        object.pathname,
        object.object_inventory_hash,
        object.sha256 artifact_sha256,
        object.byte_length::int artifact_byte_length,
        build.build_id,
        build.build_hash
      from workshop_release_publication_objects object
      inner join workshop_publication_builds build
        on build.artifact_object_id = object.object_id
      where object.release_publication_id = $1
        and object.kind = 'artifact'
    `, [ids.publication]);
    const initialIdentity = await readPersistedIdentity();
    await services.recordExecutionFailure({
      address: initialFence,
      failure: {
        code: 'PUBLICATION_TEST_FAILURE',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'Publication integration failure after artifact verification',
      },
    });
    await expect(inTransaction((transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });

    const retryFence = {
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      generation: 2,
      workflowRunId: 'publication-integration-artifact-retry',
    } as const;
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryFence.workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });
    const retriedArtifact = await services.buildAndPublishArtifact(retryFence);
    expect(retriedArtifact).toEqual(initialArtifact);
    expect(privatePutCount).toBe(1);
    expect(cryptoResolveCount).toBe(1);
    await expect(readPersistedIdentity()).resolves.toEqual(initialIdentity);
  });

  it('rejects every canonical dimension of a drifted complete build replay', async () => {
    const facts = await seedPublicationAsset();
    const initialServices = createStepService([
      ids.assetObject,
      ids.artifactObject,
      ids.build,
    ], {
      pathname: facts.sourcePathname,
      bytes: facts.sourceBytes,
    });
    const fence = { ...initialPublicationAddress('publication-integration-plan-replay-drift'), generation: 1 };
    await initialServices.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    await initialServices.buildAndPublishArtifact(fence);

    const persistence = createDrizzleWorkshopPublicationPersistence();
    const state = await inTransaction((transaction) => (
      persistence.readSealedBuild(transaction, fence)
    ));
    if (!state.ok || state.value === null) throw new Error('Expected sealed build');
    const objects = [...state.value.assets, state.value.artifact]
      .sort((left, right) => left.ordinal - right.ordinal)
      .map(({ objectId, ordinal, pathname, object }) => ({
        objectId,
        ordinal,
        pathname: publicationObjectPathnameSchema.parse(pathname) as ServerOwnedBlobPathname,
        object,
      }));
    const candidate = {
      fence,
      build: state.value.build,
      objectInventoryHash: state.value.build.data.objectInventoryHash,
      objects,
    };
    const assetIndex = objects.findIndex(({ object }) => object.kind === 'asset');
    const artifactIndex = objects.findIndex(({ object }) => object.kind === 'artifact');
    if (assetIndex < 0 || artifactIndex < 0) throw new Error('Expected complete inventory');
    const assetObject = objects[assetIndex]!.object;
    const artifactObject = objects[artifactIndex]!.object;
    if (assetObject.kind !== 'asset' || artifactObject.kind !== 'artifact') {
      throw new Error('Expected typed complete inventory');
    }
    const withObject = (index: number, object: PublicationObjectDescriptor) => (
      objects.map((entry, entryIndex) => entryIndex === index ? { ...entry, object } : entry)
    );
    const driftedManifest = {
      ...state.value.build.data.signedManifest.manifest,
      signature: {
        ...state.value.build.data.signedManifest.manifest.signature,
        value: `${'B'.repeat(85)}A`,
      },
    };
    const driftedManifestIdentity = publicationCanonicalIdentity(driftedManifest);
    const buildWithDriftedSignedOutput = {
      ...state.value.build.data,
      signedManifest: {
        ...state.value.build.data.signedManifest,
        manifest: driftedManifest,
        sha256: driftedManifestIdentity.sha256,
        byteLength: driftedManifestIdentity.payloadBytes,
      },
    };
    const persistedBuildEnvelope = state.value.build.envelope as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    const buildEnvelope = {
      ...persistedBuildEnvelope,
      data: {
        ...persistedBuildEnvelope.data,
        signedManifest: buildWithDriftedSignedOutput.signedManifest,
      },
    };
    const buildIdentity = publicationCanonicalIdentity(buildEnvelope);
    const driftedBuild = {
      data: buildWithDriftedSignedOutput,
      envelope: buildEnvelope,
      hash: buildIdentity.sha256,
    };
    const variants: SealPublicationBuildRecord[] = [
      {
        ...candidate,
        objects: withObject(assetIndex, {
          ...assetObject,
          width: assetObject.width + 1,
        }),
      },
      {
        ...candidate,
        objects: withObject(artifactIndex, {
          ...artifactObject,
          sha256: 'f'.repeat(64),
        }),
      },
      {
        ...candidate,
        objects: objects.map((entry, index) => index === assetIndex
          ? { ...entry, pathname: `${entry.pathname}.drift` as typeof entry.pathname }
          : entry),
      },
      { ...candidate, objects: objects.slice(0, -1) },
      { ...candidate, objectInventoryHash: 'e'.repeat(64) },
      { ...candidate, build: driftedBuild },
    ];
    for (const variant of variants) {
      await expect(inTransaction((transaction) => (
        persistence.sealBuild(transaction, variant)
      ))).resolves.toEqual({ ok: false, code: 'object_conflict' });
    }

    const assetIdDriftEnvelope = {
      ...persistedBuildEnvelope,
      data: {
        ...persistedBuildEnvelope.data,
        assetObjectIds: [
          ...state.value.build.data.assetObjectIds,
          publicationFixtureUuid(0x413),
        ].sort(),
      },
    };
    const assetIdDriftIdentity = publicationCanonicalIdentity(assetIdDriftEnvelope);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_builds
        set build_envelope = $2::jsonb, build_hash = $3
        where release_publication_id = $1
      `, [
        ids.publication,
        JSON.stringify(assetIdDriftEnvelope),
        assetIdDriftIdentity.sha256,
      ]);
    });
    await expect(inTransaction((transaction) => (
      persistence.readSealedBuild(transaction, fence)
    ))).resolves.toEqual({ ok: false, code: 'data_integrity' });
  });

  it('stages publication fan-out and closes it once at the parent seal', async () => {
    const services = createStepService();
    const fence = { ...initialPublicationAddress('publication-atomic-seal-negative'), generation: 1 };
    await services.registerAndClaimAttempt(initialPublicationAddress(fence.workflowRunId));
    const database = testDatabase.database;
    const inventoryHash = 'd'.repeat(64);
    const artifactSha256 = 'e'.repeat(64);
    const insertArtifact = () => database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, version, kind, environment,
        store, store_identity, public_origin, pathname, sha256, byte_length,
        mime_type, status, updated_by_attempt_id, updated_by_generation,
        updated_by_workflow_run_id
      ) values (
        $1, $2, 0, $3, $4, $5, $6, 'artifact', 'preview', 'private',
        'workshop-preview-blob-private', $7, $8, $9, 1024,
        $10, 'planned', $11, 1, $12
      )
    `, [
      ids.artifactObject,
      ids.publication,
      buildPlanHash,
      inventoryHash,
      ids.packageRecord,
      draft.version,
      publicOrigin,
      buildReleaseArtifactBlobPathname({
        packageRecordId: ids.packageRecord,
        version: draft.version,
      }),
      artifactSha256,
      DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      ids.initialAttempt,
      fence.workflowRunId,
    ]);
    const rollback = async () => {
      await database.exec('rollback').catch(() => undefined);
    };

    await database.exec('begin');
    await insertArtifact();
    await expect(database.exec('commit')).resolves.toBeDefined();

    await database.exec('begin');
    await expect(database.query(`
      update workshop_release_publications
      set object_plan_count = 1, object_plan_hash = $2,
        object_plan_sealed_at = statement_timestamp()
      where release_publication_id = $1
    `, [ids.publication, inventoryHash])).rejects.toThrow(/complete build/u);
    await rollback();

    await database.exec('begin');
    const builtAt = '2026-08-20T00:00:00.000Z';
    const buildEnvelope = {
      schemaVersion: 1,
      data: {
        buildId: ids.build,
        releasePublicationId: ids.publication,
        buildPlanHash,
        buildProfileHash: 'c'.repeat(64),
        objectInventoryHash: inventoryHash,
        artifactObjectId: ids.artifactObject,
        assetObjectIds: [],
        artifact: { sha256: artifactSha256, byteLength: 1024 },
        builtAt,
      },
    };
    await database.query(`
      insert into workshop_publication_builds (
        build_id, release_publication_id, planned_release_id, attempt_id,
        generation, workflow_run_id, artifact_object_id, build_plan_hash,
        build_profile_hash, object_inventory_hash, build_envelope, build_hash,
        built_at, created_at
      ) values ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10::jsonb,
        $11, $12, $12)
    `, [
      ids.build,
      ids.publication,
      ids.plannedRelease,
      ids.initialAttempt,
      fence.workflowRunId,
      ids.artifactObject,
      buildPlanHash,
      'c'.repeat(64),
      inventoryHash,
      JSON.stringify(buildEnvelope),
      'b'.repeat(64),
      builtAt,
    ]);
    await expect(database.exec('commit')).resolves.toBeDefined();

    await database.exec('begin');
    await database.query(`
      update workshop_release_publications
      set object_plan_count = 1, object_plan_hash = $2,
        object_plan_sealed_at = statement_timestamp()
      where release_publication_id = $1
    `, [ids.publication, inventoryHash]);
    await expect(database.exec('commit')).resolves.toBeDefined();
  });

  it('takes over an expired lease with an accurate fenced audit trail', async () => {
    await seedPackageRelationPublication();
    const services = createStepService();
    const workflowRunId = 'publication-integration-run-expired';
    const oldFence = { ...initialPublicationAddress(workflowRunId), generation: 1 };

    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.initialAttempt,
      workflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 1 });
    await services.buildAndPublishArtifact(oldFence);
    await publishPreparedAssets(services, oldFence);
    await prepareRegistrySnapshotFixture();

    // Advance only the persisted lease horizon while keeping a schema-valid,
    // exact publication/attempt fence. The takeover itself runs with every
    // trigger and constraint enabled below.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_attempts
        set lease_acquired_at = created_at,
          lease_renewed_at = created_at,
          lease_expires_at = created_at + interval '1 millisecond',
          started_at = created_at,
          updated_at = created_at
        where attempt_id = $1
      `, [ids.initialAttempt]);
      await testDatabase.database.query(`
        update workshop_release_publications publication
        set lease_acquired_at = attempt.lease_acquired_at,
          lease_renewed_at = attempt.lease_renewed_at,
          lease_expires_at = attempt.lease_expires_at,
          updated_at = attempt.updated_at
        from workshop_publication_attempts attempt
        where publication.release_publication_id = $1
          and attempt.attempt_id = $2
      `, [ids.publication, ids.initialAttempt]);
    });

    const [registryLease] = (await testDatabase.database.query<{
      retry_available_at: string;
    }>(`
      select to_char(
        lease_expires_at at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) retry_available_at
      from workshop_registry_publication_requests
      where request_id = '${registryFixture.request}'
    `)).rows;
    const blockedDetail = await readPublicationStatus(
      ids.publication,
    );
    expect(blockedDetail).toMatchObject({
      status: 'running',
      executable: false,
      retryAvailableAt: registryLease!.retry_available_at,
      attempts: [{ status: 'running', generation: 1, workflowRunId }],
    });
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true,
      value: {
        items: [{
          status: blockedDetail.status,
          canRetry: false,
          retryAvailableAt: registryLease!.retry_available_at,
          updatedAt: blockedDetail.updatedAt,
        }],
      },
    });

    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).rejects.toMatchObject({ code: 'PUBLICATION_STATE_CONFLICT' });

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.exec(`
        update workshop_registry_publication_requests
        set lease_expires_at = statement_timestamp() - interval '1 second'
        where request_id = '${registryFixture.request}'
      `);
    });
    const expiredDetail = await readPublicationStatus(
      ids.publication,
    );
    expect(expiredDetail).toMatchObject({
      status: 'running',
      executable: true,
      retryAvailableAt: null,
    });

    await expect(inTransaction(async (transaction) => (
      registerWorkshopPublicationManualRetry(actor, transaction, {
        releasePublicationId: ids.publication,
        clientRequestId: ids.retryAttempt,
      })
    ))).resolves.toMatchObject({
      changed: true,
      preparation: { status: 'ready', attemptId: ids.retryAttempt },
    });

    await expect(
      readPublicationStatus(ids.publication),
    ).resolves.toMatchObject({
      status: 'pending',
      executable: true,
      attempts: [
        {
          attemptId: ids.initialAttempt,
          status: 'failed',
          generation: 1,
          workflowRunId,
          failure: {
            data: {
              code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
              classification: 'infrastructure',
              retryable: true,
            },
          },
        },
        {
          attemptId: ids.retryAttempt,
          status: 'pending',
          generation: null,
        },
      ],
    });

    const retryWorkflowRunId = 'publication-integration-run-after-expiry';
    await expect(services.registerAndClaimAttempt({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      workflowRunId: retryWorkflowRunId,
    })).resolves.toEqual({ status: 'acquired', generation: 2 });

    await expect(services.buildAndPublishArtifact(oldFence)).rejects.toMatchObject({
      code: 'PUBLICATION_FENCE_LOST',
    });

    const lifecycle = await testDatabase.database.query<{
      publication_status: string;
      workflow_status: string;
      old_attempt_status: string;
      old_failure_code: string;
      old_failure_retryable: boolean;
      retry_attempt_status: string;
      retry_generation: number;
    }>(`
      select publication.status publication_status,
        workflow.status workflow_status,
        expired.status old_attempt_status,
        expired.failure_envelope #>> '{data,code}' old_failure_code,
        (expired.failure_envelope #>> '{data,retryable}')::boolean old_failure_retryable,
        retry.status retry_attempt_status,
        retry.generation retry_generation
      from workshop_release_publications publication
      inner join workshop_submissions submission
        on submission.submission_id = publication.submission_id
      inner join workshop_package_version_workflows workflow
        on workflow.work_item_id = submission.work_item_id
      inner join workshop_publication_attempts expired
        on expired.attempt_id = $2
      inner join workshop_publication_attempts retry
        on retry.attempt_id = $3
      where publication.release_publication_id = $1
    `, [ids.publication, ids.initialAttempt, ids.retryAttempt]);
    expect(lifecycle.rows).toEqual([{
      publication_status: 'running',
      workflow_status: 'approved',
      old_attempt_status: 'failed',
      old_failure_code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
      old_failure_retryable: true,
      retry_attempt_status: 'running',
      retry_generation: 2,
    }]);
  });
});

describe('Workshop publication manual retry', () => {
  function identityFor(
    requestActor: WorkshopActor,
  ): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
    return {
      readActor: async () => requestActor,
      async withExistingActor() {
        throw new Error('Unexpected existing actor path');
      },
      async withMutationActor(_request, mutation) {
        const decision = await inTransaction(transaction => mutation(requestActor, transaction));
        if (decision.status === 'rollback') throw decision.error;
        return { actor: requestActor, created: false, lookupKeyRotated: false, result: decision.value };
      },
    };
  }

  function dispatchWith(
    start: (work: WorkshopWorkflowDispatchWork) => Promise<unknown>,
  ): WorkshopWorkflowDispatchService {
    return createWorkshopWorkflowDispatchService({
      environment: 'preview',
      persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
      provider: { start },
      runTransaction: inTransaction,
    });
  }

  function retryAs(requestActor: WorkshopActor = actor) {
    return retryWorkshopPublication(
      identityFor(requestActor),
      new Request(
        `https://daoyuan.example/workshop/api/review/publications/${ids.publication}/attempts`,
        { method: 'POST' },
      ),
      { releasePublicationId: ids.publication, clientRequestId: ids.retryAttempt },
      {},
      startCommittedPublicationWorkflow,
    );
  }

  async function failInitialStart(): Promise<void> {
    await expect(dispatchWith(async () => {
      throw new Error('Publication provider is temporarily unavailable');
    }).dispatch({
      kind: 'publication',
      releasePublicationId: ids.publication,
    })).resolves.toEqual({ claimed: true, acknowledged: false });
    expect(await readPublicationStatus(ids.publication)).toMatchObject({
      status: 'failed',
      executable: true,
    });
  }

  function recordingStarts(workflowRunId: string) {
    const starts: WorkshopWorkflowDispatchWork[] = [];
    dispatchRuntime.current = dispatchWith(async (work) => {
      starts.push(work);
      return { workflowRunId };
    });
    return starts;
  }

  it('starts a committed retry after a failed start and does not restart its replay', async () => {
    await failInitialStart();
    const starts = recordingStarts('publication-manual-retry-run');

    await expect(retryAs()).resolves.toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
      changed: true,
    });
    expect(starts).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
    const started = await readPublicationStatus(ids.publication);
    expect(started.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ workflowRunId: 'publication-manual-retry-run' });

    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(starts).toHaveLength(1);
  });

  it('keeps a committed retry recoverable when its workflow start outcome is unknown', async () => {
    await failInitialStart();
    dispatchRuntime.current = Object.freeze({
      async dispatch() {
        throw new Error('Workflow dispatch persistence is unavailable');
      },
    });

    await expect(retryAs()).rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    const committed = await readPublicationStatus(ids.publication);
    expect(committed).toMatchObject({ status: 'pending', attemptCount: 2 });
    expect(committed.attempts.find(({ attemptId }) => attemptId === ids.retryAttempt))
      .toMatchObject({ status: 'pending', workflowRunId: null });

    const starts = recordingStarts('publication-recovered-retry-run');
    await expect(retryAs()).resolves.toMatchObject({ changed: false });
    expect(starts).toEqual([{
      kind: 'publication',
      releasePublicationId: ids.publication,
      attemptId: ids.retryAttempt,
    }]);
  });

  it('rejects a publisher without review capability before registering or starting', async () => {
    await failInitialStart();
    const starts = recordingStarts('publication-forbidden-retry-run');

    await expect(retryAs({ ...actor, roles: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(starts).toEqual([]);
    expect((await readPublicationStatus(ids.publication)).attempts).toHaveLength(1);
  });
});
