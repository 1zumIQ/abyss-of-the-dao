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
  publicationFailureDataSchemaV1,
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
const CLEANUP_ITEMS_PER_BATCH_CLAIM = 4;
const CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM = 4;
const CLEANUP_MAX_BATCH_CLAIMS = 4;
const CLEANUP_SETTLE_RESERVE_MS = 15 * 1_000;
const CLEANUP_RETRY_MAX_MS = 6 * 60 * 60 * 1_000;
// One batch claim has two item waves. Four claims run in two batch cohorts:
// ceil(4 / 2) * ceil(4 / 2) * 45s = 180s maximum Blob time.
const CLEANUP_BATCH_BLOB_BUDGET_MS = (
  Math.ceil(CLEANUP_ITEMS_PER_BATCH_CLAIM / CLEANUP_ITEM_CONCURRENCY)
  * CLEANUP_ITEM_TIMEOUT_MS
);

export type WorkshopPublicationCleanupBatchResult = Readonly<{
  claimedCount: number;
  completedCount: number;
  failedCount: number;
  hasMore: boolean;
  deadlineReached: boolean;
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
      hasMoreRuns: boolean;
    }>
  | Readonly<{
      kind: 'cleanup';
      cleanupBatchId: string;
      claimUpdatedAt: string;
      items: readonly BlobCleanupItemDataV3[];
      hasMoreItems: boolean;
    }>
  | Readonly<{
      kind: 'blocked';
      cleanupBatchId: string;
    }>;

export interface WorkshopPublicationCleanupRuntimePersistence<Transaction> {
  claimWork(transaction: Transaction, input: Readonly<{
    environment: 'preview' | 'production';
    limit: number;
    maxItemsPerBatch: number;
    maxWorkflowRunsPerBatch: number;
    claimedAt: string;
    staleBefore: string;
    pollBefore: string;
    retryBefore: string;
  }>): Promise<PublicationCleanupClaimPage>;
  renewBatchClaim(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    claimUpdatedAt: string;
    renewedAt: string;
  }>): Promise<string | null>;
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

export type PublicationCleanupClaimPage = Readonly<{
  claims: readonly PublicationCleanupClaim[];
  hasMore: boolean;
}>;

export type PublicationCleanupExecutionBudget = Readonly<{
  deadlineAt: number;
  signal?: AbortSignal;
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
  runCleanupBatch: (
    limit: number,
    budget: PublicationCleanupExecutionBudget,
  ) => Promise<WorkshopPublicationCleanupBatchResult>;
}>;

export const WORKSHOP_PUBLICATION_CLEANUP_EXECUTION_POLICY = Object.freeze({
  batchConcurrency: CLEANUP_BATCH_CONCURRENCY,
  itemConcurrency: CLEANUP_ITEM_CONCURRENCY,
  itemTimeoutMs: CLEANUP_ITEM_TIMEOUT_MS,
  itemsPerBatchClaim: CLEANUP_ITEMS_PER_BATCH_CLAIM,
  workflowRunsPerBatchClaim: CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM,
  maxBatchClaims: CLEANUP_MAX_BATCH_CLAIMS,
  settleReserveMs: CLEANUP_SETTLE_RESERVE_MS,
  maxBlobTimeMs: (
    Math.ceil(CLEANUP_MAX_BATCH_CLAIMS / CLEANUP_BATCH_CONCURRENCY)
    * CLEANUP_BATCH_BLOB_BUDGET_MS
  ),
});

export const PUBLICATION_CLEANUP_INCOMPLETE_FAILURE = (
  publicationFailureDataSchemaV1.parse({
    code: 'PUBLICATION_CLEANUP_INCOMPLETE',
    classification: 'cleanup',
    retryable: true,
    safeMessage: 'Publication cleanup has remaining objects to verify',
  })
);

class PublicationCleanupDeadlineError extends Error {
  constructor() {
    super('Publication cleanup reached its bounded execution deadline');
    this.name = 'PublicationCleanupDeadlineError';
  }
}

class PublicationCleanupFenceLostError extends Error {
  constructor() {
    super('Publication cleanup no longer owns its claim');
    this.name = 'PublicationCleanupFenceLostError';
  }
}

type CleanupClaimOutcome = Readonly<{
  completed: boolean;
  hasMore: boolean;
  deadlineReached: boolean;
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

function remainingTimeMs(
  budget: PublicationCleanupExecutionBudget,
  now: () => Date,
): number {
  return Math.max(0, budget.deadlineAt - now().getTime());
}

function claimCapacity(
  limit: number,
  budget: PublicationCleanupExecutionBudget,
  now: () => Date,
): number {
  if (budget.signal?.aborted) return 0;
  const usableTimeMs = remainingTimeMs(budget, now) - CLEANUP_SETTLE_RESERVE_MS;
  if (usableTimeMs < CLEANUP_BATCH_BLOB_BUDGET_MS) return 0;
  const completeBatchCohorts = Math.floor(
    usableTimeMs / CLEANUP_BATCH_BLOB_BUDGET_MS,
  );
  return Math.min(
    limit,
    CLEANUP_MAX_BATCH_CLAIMS,
    completeBatchCohorts * CLEANUP_BATCH_CONCURRENCY,
  );
}

function canStartItemWave(
  budget: PublicationCleanupExecutionBudget,
  now: () => Date,
): boolean {
  return !budget.signal?.aborted
    && remainingTimeMs(budget, now)
      >= CLEANUP_ITEM_TIMEOUT_MS + CLEANUP_SETTLE_RESERVE_MS;
}

function createItemSignal(
  budget: PublicationCleanupExecutionBudget,
): Readonly<{ signal: AbortSignal; dispose: () => void }> {
  const controller = new AbortController();
  const abortFromBudget = () => {
    if (!controller.signal.aborted) {
      controller.abort(
        budget.signal?.reason
          ?? new DOMException('Publication cleanup aborted', 'AbortError'),
      );
    }
  };
  if (budget.signal?.aborted) {
    abortFromBudget();
  } else {
    budget.signal?.addEventListener('abort', abortFromBudget, { once: true });
  }
  const timeout = setTimeout(() => {
    if (!controller.signal.aborted) {
      controller.abort(new PublicationCleanupDeadlineError());
    }
  }, CLEANUP_ITEM_TIMEOUT_MS);
  timeout.unref();
  return Object.freeze({
    signal: controller.signal,
    dispose() {
      clearTimeout(timeout);
      budget.signal?.removeEventListener('abort', abortFromBudget);
    },
  });
}

function raceWithSignal<Result>(
  operation: Promise<Result>,
  signal: AbortSignal,
): Promise<Result> {
  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException('Publication cleanup aborted', 'AbortError'),
    );
  }
  return new Promise((resolve, reject) => {
    const abort = () => reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException('Publication cleanup aborted', 'AbortError'),
    );
    signal.addEventListener('abort', abort, { once: true });
    operation.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', abort);
    });
  });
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
    cleanupBatchId: string,
    claimUpdatedAt: string,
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
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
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

  async function renewClaim(
    cleanupBatchId: string,
    claimUpdatedAt: string,
  ): Promise<string | null> {
    return options.runTransaction((transaction) => (
      options.persistence.renewBatchClaim(transaction, {
        cleanupBatchId,
        claimUpdatedAt,
        renewedAt: laterThan(now(), claimUpdatedAt),
      })
    ));
  }

  async function releaseCleanupClaim(
    cleanupBatchId: string,
    claimUpdatedAt: string,
    failure: PublicationFailureV1,
  ): Promise<boolean> {
    return options.runTransaction((transaction) => (
      options.persistence.recordBatchFailure(transaction, {
        cleanupBatchId,
        claimUpdatedAt,
        failure,
        failedAt: laterThan(now(), claimUpdatedAt),
      })
    )).catch(() => false);
  }

  async function processItem(
    cleanupBatchId: string,
    claimUpdatedAt: string,
    rawItem: BlobCleanupItemDataV3,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<Readonly<{ ok: boolean; failure?: PublicationFailureV1 }>> {
    let item = blobCleanupItemDataSchemaV3.parse(rawItem);
    const bounded = createItemSignal(budget);
    try {
      const safe = await options.runTransaction((transaction) => (
        options.persistence.assertItemDeletable(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
        })
      ));
      if (!safe) throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
      bounded.signal.throwIfAborted();

      const pathname = objectPathname(item);
      const store = item.store === 'public'
        ? options.blobPlatform.publicStore
        : options.blobPlatform.privateStore;
      if (item.destination === null) {
        const metadata = await store.head(pathname, { signal: bounded.signal });
        if (metadata === null) {
          const deletedAt = laterThan(now(), item.updatedAt);
          const changed = await options.runTransaction((transaction) => (
            options.persistence.recordItemDeleted(transaction, {
              cleanupBatchId,
              cleanupItemId: item.cleanupItemId,
              claimUpdatedAt,
              expectedAttemptCount: item.attemptCount,
              deletedAt,
            })
          ));
          if (!changed) throw new PublicationCleanupFenceLostError();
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
        }, bounded.signal);
        bounded.signal.throwIfAborted();
        const claimedItem = await options.runTransaction(async (transaction) => {
          const frozen = await options.persistence.freezeItemDestination(transaction, {
            cleanupBatchId,
            cleanupItemId: item.cleanupItemId,
            claimUpdatedAt,
            expectedAttemptCount: item.attemptCount,
            destination,
            updatedAt: laterThan(now(), item.updatedAt),
          });
          if (!frozen) return null;
          return options.persistence.beginItemDeletion(transaction, {
            cleanupBatchId,
            cleanupItemId: frozen.cleanupItemId,
            claimUpdatedAt,
            expectedAttemptCount: frozen.attemptCount,
            updatedAt: laterThan(now(), frozen.updatedAt),
          });
        });
        if (!claimedItem) throw new PublicationCleanupFenceLostError();
        item = claimedItem;
      } else if (item.status === 'pending' || item.status === 'failed') {
        const deleting = await options.runTransaction((transaction) => (
          options.persistence.beginItemDeletion(transaction, {
            cleanupBatchId,
            cleanupItemId: item.cleanupItemId,
            claimUpdatedAt,
            expectedAttemptCount: item.attemptCount,
            updatedAt: laterThan(now(), item.updatedAt),
          })
        ));
        if (!deleting) throw new PublicationCleanupFenceLostError();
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
        signal: bounded.signal,
      });
      const deletedAt = laterThan(now(), item.updatedAt);
      const changed = await options.runTransaction((transaction) => (
        options.persistence.recordItemDeleted(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          deletedAt,
        })
      ));
      if (!changed) throw new PublicationCleanupFenceLostError();
      return Object.freeze({ ok: changed });
    } catch (error) {
      if (error instanceof PublicationCleanupFenceLostError) {
        return Object.freeze({ ok: false });
      }
      return Object.freeze({
        ok: false,
        failure: await recordFailure(
          cleanupBatchId,
          claimUpdatedAt,
          item,
          error,
        ),
      });
    } finally {
      bounded.dispose();
    }
  }

  async function processWaiting(
    claim: Extract<PublicationCleanupClaim, { kind: 'waiting' }>,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<CleanupClaimOutcome> {
    let claimUpdatedAt = claim.claimUpdatedAt;
    try {
      const terminalRunIds: string[] = [];
      for (
        let offset = 0;
        offset < claim.workflowRuns.length;
        offset += CLEANUP_ITEM_CONCURRENCY
      ) {
        if (!canStartItemWave(budget, now)) {
          return Object.freeze({
            completed: true,
            hasMore: true,
            deadlineReached: true,
          });
        }
        const renewedAt = await renewClaim(claim.cleanupBatchId, claimUpdatedAt);
        if (renewedAt === null) {
          return Object.freeze({
            completed: false,
            hasMore: true,
            deadlineReached: false,
          });
        }
        claimUpdatedAt = renewedAt;
        const bounded = createItemSignal(budget);
        try {
          const wave = claim.workflowRuns.slice(
            offset,
            offset + CLEANUP_ITEM_CONCURRENCY,
          );
          const statuses = await pMap(wave, async ({ workflowRunId }) => {
            const status = workflowStatusSchema.parse(await raceWithSignal(
              options.workflow.readStatus(workflowRunId),
              bounded.signal,
            ));
            return TERMINAL_WORKFLOW_STATUSES.has(
              status as 'completed' | 'failed' | 'cancelled',
            ) ? workflowRunId : null;
          }, { concurrency: CLEANUP_ITEM_CONCURRENCY });
          terminalRunIds.push(...statuses.filter(
            (workflowRunId): workflowRunId is string => workflowRunId !== null,
          ));
        } finally {
          bounded.dispose();
        }
      }
      if (terminalRunIds.length > 0) {
        const changed = await options.runTransaction((transaction) => (
          options.persistence.recordWorkflowRunsTerminal(transaction, {
            cleanupBatchId: claim.cleanupBatchId,
            claimUpdatedAt,
            workflowRunIds: terminalRunIds,
            terminalAt: laterThan(now(), claimUpdatedAt),
          })
        ));
        if (!changed) {
          return Object.freeze({
            completed: false,
            hasMore: true,
            deadlineReached: false,
          });
        }
      }
      return Object.freeze({
        completed: true,
        // Either active runs remain or this transition made the cleanup batch pending.
        hasMore: true,
        deadlineReached: false,
      });
    } catch {
      // Provider absence or outage is not terminal evidence. The durable run
      // remains active and will be polled by a later bounded maintenance pass.
      return Object.freeze({
        completed: false,
        hasMore: true,
        deadlineReached: false,
      });
    }
  }

  async function processCleanup(
    claim: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<CleanupClaimOutcome> {
    let claimUpdatedAt = claim.claimUpdatedAt;
    try {
      for (
        let offset = 0;
        offset < claim.items.length;
        offset += CLEANUP_ITEM_CONCURRENCY
      ) {
        if (!canStartItemWave(budget, now)) {
          const released = await releaseCleanupClaim(
            claim.cleanupBatchId,
            claimUpdatedAt,
            PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
          );
          return Object.freeze({
            completed: released,
            hasMore: true,
            deadlineReached: true,
          });
        }
        const renewedAt = await renewClaim(claim.cleanupBatchId, claimUpdatedAt);
        if (renewedAt === null) {
          return Object.freeze({
            completed: false,
            hasMore: true,
            deadlineReached: false,
          });
        }
        claimUpdatedAt = renewedAt;
        const wave = claim.items.slice(offset, offset + CLEANUP_ITEM_CONCURRENCY);
        const results = await pMap(
          wave,
          (item) => processItem(
            claim.cleanupBatchId,
            claimUpdatedAt,
            item,
            budget,
          ),
          { concurrency: CLEANUP_ITEM_CONCURRENCY },
        );
        if (results.some((result) => !result.ok && result.failure === undefined)) {
          return Object.freeze({
            completed: false,
            hasMore: true,
            deadlineReached: false,
          });
        }
        const failures = results.flatMap(
          (result) => result.failure ? [result.failure] : [],
        );
        const firstFailure = failures.find(
          (failure) => !failure.retryable,
        ) ?? failures[0];
        if (firstFailure) {
          await releaseCleanupClaim(
            claim.cleanupBatchId,
            claimUpdatedAt,
            firstFailure,
          );
          return Object.freeze({
            completed: false,
            hasMore: firstFailure.retryable,
            deadlineReached: false,
          });
        }
      }

      if (claim.hasMoreItems) {
        const released = await releaseCleanupClaim(
          claim.cleanupBatchId,
          claimUpdatedAt,
          PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
        );
        return Object.freeze({
          completed: released,
          hasMore: true,
          deadlineReached: false,
        });
      }

      const completed = await options.runTransaction((transaction) => (
        options.persistence.completeBatch(transaction, {
          cleanupBatchId: claim.cleanupBatchId,
          claimUpdatedAt,
          completedAt: laterThan(now(), claimUpdatedAt),
        })
      ));
      return Object.freeze({
        completed,
        hasMore: !completed,
        deadlineReached: false,
      });
    } catch (error) {
      const failure = classifyPublicationFailure('cleanup', error).failure;
      await releaseCleanupClaim(claim.cleanupBatchId, claimUpdatedAt, failure);
      return Object.freeze({
        completed: false,
        hasMore: failure.retryable,
        deadlineReached: error instanceof PublicationCleanupDeadlineError,
      });
    }
  }

  return Object.freeze({
    async runCleanupBatch(rawLimit, budget) {
      const limit = cleanupLimitSchema.parse(rawLimit);
      if (
        !Number.isSafeInteger(budget.deadlineAt)
        || budget.deadlineAt <= 0
      ) {
        throw new RangeError('Publication cleanup deadline must be a positive epoch time');
      }
      const boundedLimit = claimCapacity(limit, budget, now);
      if (boundedLimit === 0) {
        return Object.freeze({
          claimedCount: 0,
          completedCount: 0,
          failedCount: 0,
          hasMore: true,
          deadlineReached: true,
        });
      }
      const claimed = now();
      const page = await options.runTransaction((transaction) => (
        options.persistence.claimWork(transaction, {
          environment: options.blobPlatform.environment,
          limit: boundedLimit,
          maxItemsPerBatch: CLEANUP_ITEMS_PER_BATCH_CLAIM,
          maxWorkflowRunsPerBatch: CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM,
          claimedAt: claimed.toISOString(),
          staleBefore: new Date(claimed.getTime() - CLEANUP_BATCH_STALE_MS).toISOString(),
          pollBefore: new Date(claimed.getTime() - CLEANUP_WAITING_POLL_MS).toISOString(),
          retryBefore: new Date(claimed.getTime() - CLEANUP_BATCH_RETRY_MS).toISOString(),
        })
      ));
      const outcomes = await pMap(page.claims, (claim): Promise<CleanupClaimOutcome> => {
        if (claim.kind === 'blocked') {
          return Promise.resolve(Object.freeze({
            completed: false,
            hasMore: false,
            deadlineReached: false,
          }));
        }
        return claim.kind === 'waiting'
          ? processWaiting(claim, budget)
          : processCleanup(claim, budget);
      }, { concurrency: CLEANUP_BATCH_CONCURRENCY });
      const completedCount = outcomes.filter(({ completed }) => completed).length;
      return Object.freeze({
        claimedCount: page.claims.length,
        completedCount,
        failedCount: page.claims.length - completedCount,
        hasMore: page.hasMore || outcomes.some(({ hasMore }) => hasMore),
        deadlineReached: outcomes.some(({ deadlineReached }) => deadlineReached),
      });
    },
  });
}
