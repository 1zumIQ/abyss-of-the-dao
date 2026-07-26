import 'server-only';

import pMapImport from 'p-map';
import { getDownloadUrl } from '@vercel/blob';
import { z } from 'zod';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupItemDataSchemaV3,
  blobCleanupObjectUrlV2,
  blobCleanupObjectDestinationSchemaV3,
  type BlobCleanupItemDataV3,
  type BlobCleanupObjectDestinationV3,
  type PublicationFailureV1,
} from '@/modules/publication/domain';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  buildRegistryReleaseDocumentBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import { classifyPublicationFailure } from './errors';
import {
  deleteVerifiedPublicationObject,
  PublicationObjectStorageError,
  readVerifiedPublicationSource,
} from './object-storage';

type PMap = typeof pMapImport;
const pMapModule = pMapImport as PMap | Readonly<{ default: PMap }>;
const pMap = typeof pMapModule === 'function' ? pMapModule : pMapModule.default;

const cleanupLimitSchema = z.number().int().min(1).max(16);
const workflowStatusSchema = z.enum([
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
]);
const TERMINAL_WORKFLOW_STATUSES = new Set([
  'completed',
  'failed',
  'cancelled',
] as const);

const CLEANUP_BATCH_STALE_MS = 5 * 60 * 1_000;
const CLEANUP_WAITING_POLL_MS = 60 * 1_000;
const CLEANUP_BATCH_RETRY_MS = 60 * 1_000;
const CLEANUP_ITEM_TIMEOUT_MS = 45 * 1_000;
const CLEANUP_ITEM_CONCURRENCY = 2;
const CLEANUP_BATCH_CONCURRENCY = 2;
const CLEANUP_RETRY_MAX_MS = 6 * 60 * 60 * 1_000;

export type WorkshopPublicationCleanupBatchResult = Readonly<{
  claimedCount: number;
  completedCount: number;
  failedCount: number;
}>;

export type PublicationCleanupWorkflowRun = Readonly<{
  workflowRunId: string;
}>;

export type PublicationCleanupClaim =
  | Readonly<{
      kind: 'waiting';
      cleanupBatchId: string;
      claimUpdatedAt: string;
      workflowRuns: readonly PublicationCleanupWorkflowRun[];
    }>
  | Readonly<{
      kind: 'cleanup';
      cleanupBatchId: string;
      claimUpdatedAt: string;
      items: readonly BlobCleanupItemDataV3[];
    }>
  | Readonly<{
      kind: 'blocked';
      cleanupBatchId: string;
    }>;

export interface WorkshopPublicationCleanupRuntimePersistence<Transaction> {
  claimWork(transaction: Transaction, input: Readonly<{
    environment: 'preview' | 'production';
    limit: number;
    claimedAt: string;
    staleBefore: string;
    pollBefore: string;
    retryBefore: string;
  }>): Promise<readonly PublicationCleanupClaim[]>;
  recordWorkflowRunsTerminal(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    claimUpdatedAt: string;
    workflowRunIds: readonly string[];
    terminalAt: string;
  }>): Promise<boolean>;
  assertItemDeletable(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
  }>): Promise<boolean>;
  freezeItemDestination(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    destination: BlobCleanupObjectDestinationV3;
    updatedAt: string;
  }>): Promise<BlobCleanupItemDataV3 | null>;
  beginItemDeletion(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    updatedAt: string;
  }>): Promise<BlobCleanupItemDataV3 | null>;
  recordItemDeleted(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    deletedAt: string;
  }>): Promise<boolean>;
  recordItemFailure(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    failure: PublicationFailureV1;
    failedAt: string;
    nextAttemptAt: string | null;
  }>): Promise<boolean>;
  completeBatch(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    claimUpdatedAt: string;
    completedAt: string;
  }>): Promise<boolean>;
  recordBatchFailure(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    claimUpdatedAt: string;
    failure: PublicationFailureV1;
    failedAt: string;
  }>): Promise<boolean>;
}

export type PublicationCleanupWorkflowStatusPort = Readonly<{
  readStatus: (workflowRunId: string) => Promise<unknown>;
}>;

export type CreateWorkshopPublicationCleanupServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopPublicationCleanupRuntimePersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  blobPlatform: WorkshopBlobPlatformPort;
  workflow: PublicationCleanupWorkflowStatusPort;
  now?: () => Date;
}>;

export type WorkshopPublicationCleanupService = Readonly<{
  runCleanupBatch: (limit: number) => Promise<WorkshopPublicationCleanupBatchResult>;
}>;

function laterThan(now: Date, lowerBound: string): string {
  return new Date(Math.max(now.getTime(), Date.parse(lowerBound) + 1)).toISOString();
}

function retryAt(
  failedAt: Date,
  attemptCount: number,
  retryAfterMs?: number,
): string {
  const exponential = Math.min(
    CLEANUP_RETRY_MAX_MS,
    60_000 * (2 ** Math.min(Math.max(0, attemptCount - 1), 8)),
  );
  return new Date(
    failedAt.getTime() + Math.max(exponential, retryAfterMs ?? 0),
  ).toISOString();
}

function objectPathname(item: BlobCleanupItemDataV3) {
  const pathname = item.object.kind === 'artifact'
    ? buildReleaseArtifactBlobPathname({
        packageRecordId: item.owner.packageRecordId,
        version: item.owner.version,
      })
    : item.object.kind === 'asset'
      ? buildReleaseImageBlobPathname({
          packageRecordId: item.owner.packageRecordId,
          version: item.owner.version,
          sha256: item.object.sha256,
        })
      : buildRegistryReleaseDocumentBlobPathname({
          packageRecordId: item.owner.packageRecordId,
          version: item.owner.version,
        });
  if (pathname !== item.pathname) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return pathname;
}

function contentIdentity(item: BlobCleanupItemDataV3): Readonly<{
  sha256: string;
  byteLength: number;
  contentType: string;
}> {
  if (item.object.sha256 === null || item.object.byteLength === null) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return Object.freeze({
    sha256: item.object.sha256,
    byteLength: item.object.byteLength,
    contentType: item.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : item.object.kind === 'artifact'
        ? PUBLICATION_ARTIFACT_CONTENT_TYPE
        : REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  });
}

function recoveredDestination(
  item: BlobCleanupItemDataV3,
  metadata: WorkshopBlobMetadata,
): BlobCleanupObjectDestinationV3 {
  const identity = contentIdentity(item);
  const expectedPublicUrl = item.store === 'public'
    ? blobCleanupObjectUrlV2(item.publicOrigin, item.pathname)
    : null;
  let privateUrlMatches = false;
  try {
    const url = new URL(metadata.url);
    privateUrlMatches = url.protocol === 'https:'
      && url.username === ''
      && url.password === ''
      && url.pathname === `/${item.pathname}`
      && url.search === ''
      && url.hash === ''
      && url.toString() === metadata.url;
  } catch {
    privateUrlMatches = false;
  }
  if (
    metadata.pathname !== item.pathname
    || metadata.size !== identity.byteLength
    || metadata.contentType !== identity.contentType
    || (
      item.store === 'public'
        ? (
            metadata.url !== expectedPublicUrl
            || metadata.downloadUrl !== getDownloadUrl(expectedPublicUrl)
          )
        : !privateUrlMatches
    )
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return blobCleanupObjectDestinationSchemaV3.parse({
    store: item.store,
    url: metadata.url,
    ...(item.store === 'public' ? { downloadUrl: metadata.downloadUrl } : {}),
    etag: metadata.etag,
    contentType: metadata.contentType,
  });
}

export function createWorkshopPublicationCleanupService<Transaction>(
  options: CreateWorkshopPublicationCleanupServiceOptions<Transaction>,
): WorkshopPublicationCleanupService {
  const now = options.now ?? (() => new Date());

  async function recordFailure(
    claim: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
    item: BlobCleanupItemDataV3,
    error: unknown,
  ): Promise<PublicationFailureV1> {
    const classified = classifyPublicationFailure('cleanup', error);
    if (item.status === 'deleting') {
      const failed = now();
      const failedAt = laterThan(failed, item.updatedAt);
      await options.runTransaction((transaction) => options.persistence.recordItemFailure(
        transaction,
        {
          cleanupBatchId: claim.cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt: claim.claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          failure: classified.failure,
          failedAt,
          nextAttemptAt: classified.failure.retryable
            ? retryAt(failed, item.attemptCount, classified.retryAfterMs)
            : null,
        },
      )).catch(() => false);
    }
    return classified.failure;
  }

  async function processItem(
    claim: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
    rawItem: BlobCleanupItemDataV3,
  ): Promise<Readonly<{ ok: boolean; failure?: PublicationFailureV1 }>> {
    let item = blobCleanupItemDataSchemaV3.parse(rawItem);
    const signal = AbortSignal.timeout(CLEANUP_ITEM_TIMEOUT_MS);
    try {
      const safe = await options.runTransaction((transaction) => (
        options.persistence.assertItemDeletable(transaction, {
          cleanupBatchId: claim.cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt: claim.claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
        })
      ));
      if (!safe) throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');

      const pathname = objectPathname(item);
      const store = item.store === 'public'
        ? options.blobPlatform.publicStore
        : options.blobPlatform.privateStore;
      if (item.destination === null) {
        const metadata = await store.head(pathname, { signal });
        if (metadata === null) {
          const deletedAt = laterThan(now(), item.updatedAt);
          const changed = await options.runTransaction((transaction) => (
            options.persistence.recordItemDeleted(transaction, {
              cleanupBatchId: claim.cleanupBatchId,
              cleanupItemId: item.cleanupItemId,
              claimUpdatedAt: claim.claimUpdatedAt,
              expectedAttemptCount: item.attemptCount,
              deletedAt,
            })
          ));
          return Object.freeze({ ok: changed });
        }
        const destination = recoveredDestination(item, metadata);
        const identity = contentIdentity(item);
        await readVerifiedPublicationSource(store, {
          pathname,
          ...identity,
          etag: destination.etag,
          ...(destination.store === 'public'
            ? {
                url: destination.url,
                downloadUrl: destination.downloadUrl,
              }
            : {}),
        }, signal);
        const claimedItem = await options.runTransaction(async (transaction) => {
          const frozen = await options.persistence.freezeItemDestination(transaction, {
            cleanupBatchId: claim.cleanupBatchId,
            cleanupItemId: item.cleanupItemId,
            claimUpdatedAt: claim.claimUpdatedAt,
            expectedAttemptCount: item.attemptCount,
            destination,
            updatedAt: laterThan(now(), item.updatedAt),
          });
          if (!frozen) return null;
          return options.persistence.beginItemDeletion(transaction, {
            cleanupBatchId: claim.cleanupBatchId,
            cleanupItemId: frozen.cleanupItemId,
            claimUpdatedAt: claim.claimUpdatedAt,
            expectedAttemptCount: frozen.attemptCount,
            updatedAt: laterThan(now(), frozen.updatedAt),
          });
        });
        if (!claimedItem) throw new Error('Publication cleanup item fence was lost');
        item = claimedItem;
      } else if (item.status === 'pending' || item.status === 'failed') {
        const deleting = await options.runTransaction((transaction) => (
          options.persistence.beginItemDeletion(transaction, {
            cleanupBatchId: claim.cleanupBatchId,
            cleanupItemId: item.cleanupItemId,
            claimUpdatedAt: claim.claimUpdatedAt,
            expectedAttemptCount: item.attemptCount,
            updatedAt: laterThan(now(), item.updatedAt),
          })
        ));
        if (!deleting) throw new Error('Publication cleanup item fence was lost');
        item = deleting;
      }

      if (item.status !== 'deleting' || item.destination === null) {
        throw new Error('Publication cleanup item was not durably claimed');
      }
      const identity = contentIdentity(item);
      await deleteVerifiedPublicationObject({
        store,
        identity: {
          pathname,
          ...identity,
          etag: item.destination.etag,
          ...(item.destination.store === 'public'
            ? {
                url: item.destination.url,
                downloadUrl: item.destination.downloadUrl,
              }
            : {}),
        },
        signal,
      });
      const deletedAt = laterThan(now(), item.updatedAt);
      const changed = await options.runTransaction((transaction) => (
        options.persistence.recordItemDeleted(transaction, {
          cleanupBatchId: claim.cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt: claim.claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          deletedAt,
        })
      ));
      return Object.freeze({ ok: changed });
    } catch (error) {
      return Object.freeze({ ok: false, failure: await recordFailure(claim, item, error) });
    }
  }

  async function processWaiting(
    claim: Extract<PublicationCleanupClaim, { kind: 'waiting' }>,
  ): Promise<boolean> {
    try {
      const terminalRunIds = (await pMap(claim.workflowRuns, async ({ workflowRunId }) => {
        const status = workflowStatusSchema.parse(
          await options.workflow.readStatus(workflowRunId),
        );
        return TERMINAL_WORKFLOW_STATUSES.has(
          status as 'completed' | 'failed' | 'cancelled',
        ) ? workflowRunId : null;
      }, { concurrency: CLEANUP_ITEM_CONCURRENCY })).filter(
        (workflowRunId): workflowRunId is string => workflowRunId !== null,
      );
      if (terminalRunIds.length > 0) {
        await options.runTransaction((transaction) => (
          options.persistence.recordWorkflowRunsTerminal(transaction, {
            cleanupBatchId: claim.cleanupBatchId,
            claimUpdatedAt: claim.claimUpdatedAt,
            workflowRunIds: terminalRunIds,
            terminalAt: laterThan(now(), claim.claimUpdatedAt),
          })
        ));
      }
      return true;
    } catch {
      // Provider absence or outage is not terminal evidence. The durable run
      // remains active and will be polled by a later bounded maintenance pass.
      return false;
    }
  }

  async function processCleanup(
    claim: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
  ): Promise<boolean> {
    const results = await pMap(
      claim.items,
      (item) => processItem(claim, item),
      { concurrency: CLEANUP_ITEM_CONCURRENCY },
    );
    const failures = results.flatMap((result) => result.failure ? [result.failure] : []);
    const firstFailure = failures.find((failure) => !failure.retryable) ?? failures[0];
    if (firstFailure) {
      await options.runTransaction((transaction) => options.persistence.recordBatchFailure(
        transaction,
        {
          cleanupBatchId: claim.cleanupBatchId,
          claimUpdatedAt: claim.claimUpdatedAt,
          failure: firstFailure,
          failedAt: laterThan(now(), claim.claimUpdatedAt),
        },
      )).catch(() => false);
      return false;
    }
    return options.runTransaction((transaction) => options.persistence.completeBatch(
      transaction,
      {
        cleanupBatchId: claim.cleanupBatchId,
        claimUpdatedAt: claim.claimUpdatedAt,
        completedAt: laterThan(now(), claim.claimUpdatedAt),
      },
    ));
  }

  return Object.freeze({
    async runCleanupBatch(rawLimit) {
      const limit = cleanupLimitSchema.parse(rawLimit);
      const claimed = now();
      const claims = await options.runTransaction((transaction) => (
        options.persistence.claimWork(transaction, {
          environment: options.blobPlatform.environment,
          limit,
          claimedAt: claimed.toISOString(),
          staleBefore: new Date(claimed.getTime() - CLEANUP_BATCH_STALE_MS).toISOString(),
          pollBefore: new Date(claimed.getTime() - CLEANUP_WAITING_POLL_MS).toISOString(),
          retryBefore: new Date(claimed.getTime() - CLEANUP_BATCH_RETRY_MS).toISOString(),
        })
      ));
      const outcomes = await pMap(claims, (claim) => {
        if (claim.kind === 'blocked') return false;
        return claim.kind === 'waiting'
          ? processWaiting(claim)
          : processCleanup(claim);
      }, { concurrency: CLEANUP_BATCH_CONCURRENCY });
      const completedCount = outcomes.filter(Boolean).length;
      return Object.freeze({
        claimedCount: claims.length,
        completedCount,
        failedCount: claims.length - completedCount,
      });
    },
  });
}
