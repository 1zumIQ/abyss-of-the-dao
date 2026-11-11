import 'server-only';

import pMapImport from 'p-map';
import { z } from 'zod';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupItemDataSchemaV1,
  blobCleanupObjectUrlV1,
  blobCleanupObjectDestinationSchemaV1,
  publicationFailureDataSchemaV1,
  type BlobCleanupItemDataV1,
  type BlobCleanupObjectDestinationV1,
  type PublicationFailureV1,
} from '@daoyuan/publication/domain';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  buildReleaseImageDerivedBlobPathnames,
  buildRegistryReleaseDocumentBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';
import {
  workshopPublicDownloadUrl,
} from '@daoyuan/domain/assets/object-url';

import { classifyPublicationFailure } from './errors';
import {
  deleteVerifiedPublicationObject,
  PublicationObjectStorageError,
  readVerifiedPublicationSource,
} from './object-storage';

type PMap = typeof pMapImport;
const pMapModule = pMapImport as PMap | Readonly<{ default: PMap }>;
const pMap = typeof pMapModule === 'function' ? pMapModule : pMapModule.default;

const cleanupBatchIdSchema = z.uuidv7();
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
const CLEANUP_ITEM_TIMEOUT_MS = 45 * 1_000;
const CLEANUP_ITEM_CONCURRENCY = 2;
const CLEANUP_ITEMS_PER_BATCH_CLAIM = 4;
const CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM = 4;
const CLEANUP_SETTLE_RESERVE_MS = 15 * 1_000;
const CLEANUP_RETRY_MAX_MS = 6 * 60 * 60 * 1_000;
// One delivery has at most two concurrent item sub-waves.
const CLEANUP_BATCH_BLOB_BUDGET_MS = (
  Math.ceil(CLEANUP_ITEMS_PER_BATCH_CLAIM / CLEANUP_ITEM_CONCURRENCY)
  * CLEANUP_ITEM_TIMEOUT_MS
);

type WorkshopPublicationCleanupExecutionResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'continue' }>
  | Readonly<{ status: 'workflow_wait' }>
  | Readonly<{ status: 'not_due'; nextAttemptAt: string }>
  | Readonly<{ status: 'lease_held'; retryAt: string }>
  | Readonly<{ status: 'retryable'; nextAttemptAt: string }>;

type PublicationCleanupWorkflowRun = Readonly<{
  workflowRunId: string;
}>;

export type PublicationCleanupClaim =
  | Readonly<{ kind: 'completed' }>
  | Readonly<{ kind: 'terminal' }>
  | Readonly<{ kind: 'not_due'; nextAttemptAt: string }>
  | Readonly<{ kind: 'lease_held'; retryAt: string }>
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
      items: readonly BlobCleanupItemDataV1[];
      hasMoreItems: boolean;
      nextAttemptAt: string | null;
    }>
  | Readonly<{
      kind: 'blocked';
      cleanupBatchId: string;
    }>;

export interface WorkshopPublicationCleanupRuntimePersistence<Transaction> {
  claimBatch(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    environment: 'preview' | 'production';
    maxItemsPerBatch: number;
    maxWorkflowRunsPerBatch: number;
    claimedAt: string;
    staleBefore: string;
  }>): Promise<PublicationCleanupClaim>;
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
  }>): Promise<'deletable' | 'blocked' | 'fence_lost'>;
  freezeItemDestination(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    destination: BlobCleanupObjectDestinationV1;
    updatedAt: string;
  }>): Promise<BlobCleanupItemDataV1 | null>;
  beginItemDeletion(transaction: Transaction, input: Readonly<{
    cleanupBatchId: string;
    cleanupItemId: string;
    claimUpdatedAt: string;
    expectedAttemptCount: number;
    updatedAt: string;
  }>): Promise<BlobCleanupItemDataV1 | null>;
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
  }>): Promise<'completed' | 'incomplete' | 'fence_lost'>;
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

type PublicationCleanupExecutionBudget = Readonly<{
  deadlineAt: number;
  signal?: AbortSignal;
}>;

type CreateWorkshopPublicationCleanupServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopPublicationCleanupRuntimePersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  blobPlatform: WorkshopBlobPlatformPort;
  workflow: PublicationCleanupWorkflowStatusPort;
  now?: () => Date;
}>;

export type WorkshopPublicationCleanupService = Readonly<{
  runCleanupById: (
    cleanupBatchId: string,
    budget: PublicationCleanupExecutionBudget,
  ) => Promise<WorkshopPublicationCleanupExecutionResult>;
}>;

export const WORKSHOP_PUBLICATION_CLEANUP_EXECUTION_POLICY = Object.freeze({
  itemConcurrency: CLEANUP_ITEM_CONCURRENCY,
  itemTimeoutMs: CLEANUP_ITEM_TIMEOUT_MS,
  itemsPerBatchClaim: CLEANUP_ITEMS_PER_BATCH_CLAIM,
  workflowRunsPerBatchClaim: CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM,
  settleReserveMs: CLEANUP_SETTLE_RESERVE_MS,
  maxBlobTimeMs: CLEANUP_BATCH_BLOB_BUDGET_MS,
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
  constructor(options?: ErrorOptions) {
    super('Publication cleanup reached its bounded execution deadline', options);
    this.name = 'PublicationCleanupDeadlineError';
  }
}

class PublicationCleanupFenceLostError extends Error {
  constructor(options?: ErrorOptions) {
    super('Publication cleanup no longer owns its claim', options);
    this.name = 'PublicationCleanupFenceLostError';
  }
}

class PublicationCleanupSettlementError extends Error {
  constructor(cause: unknown) {
    super('Publication cleanup settlement is uncertain', { cause });
    this.name = 'PublicationCleanupSettlementError';
  }
}

type CleanupItemOutcome =
  | Readonly<{ ok: true }>
  | Readonly<{
      ok: false;
      failure: PublicationFailureV1;
      nextAttemptAt: string | null;
      cause: unknown;
      attemptCount: number;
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

function objectPathname(item: BlobCleanupItemDataV1) {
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

function contentIdentity(item: BlobCleanupItemDataV1): Readonly<{
  sha256: string;
  byteLength: number;
  contentType: string;
}> {
  return Object.freeze({
    sha256: item.object.sha256,
    byteLength: item.object.byteLength,
    contentType: item.object.kind === 'asset'
      ? PUBLICATION_ASSET_CONTENT_TYPE
      : item.object.kind === 'artifact'
        ? DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE
        : REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  });
}

function recoveredDestination(
  item: BlobCleanupItemDataV1,
  metadata: WorkshopBlobMetadata,
): BlobCleanupObjectDestinationV1 {
  const identity = contentIdentity(item);
  const expectedPublicUrl = item.store === 'public'
    ? blobCleanupObjectUrlV1(item.publicOrigin, item.pathname)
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
            || metadata.downloadUrl !== workshopPublicDownloadUrl(expectedPublicUrl)
          )
        : !privateUrlMatches
    )
  ) {
    throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
  }
  return blobCleanupObjectDestinationSchemaV1.parse({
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

  async function settle<Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    try {
      return await options.runTransaction(operation);
    } catch (error) {
      throw new PublicationCleanupSettlementError(error);
    }
  }

  async function recordFailure(
    cleanupBatchId: string,
    claimUpdatedAt: string,
    item: BlobCleanupItemDataV1,
    error: unknown,
  ): Promise<Extract<CleanupItemOutcome, { ok: false }>> {
    const classified = classifyPublicationFailure('cleanup', error);
    const failed = now();
    const nextAttemptAt = classified.failure.retryable
      ? retryAt(failed, item.attemptCount, classified.retryAfterMs)
      : null;
    if (item.status === 'deleting') {
      const failedAt = laterThan(failed, item.updatedAt);
      const changed = await settle((transaction) => options.persistence.recordItemFailure(
        transaction,
        {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          failure: classified.failure,
          failedAt,
          nextAttemptAt,
        },
      ));
      if (!changed) throw new PublicationCleanupFenceLostError();
    }
    return Object.freeze({
      ok: false,
      failure: classified.failure,
      nextAttemptAt,
      cause: error,
      attemptCount: item.attemptCount,
    });
  }

  async function renewClaim(
    cleanupBatchId: string,
    claimUpdatedAt: string,
  ): Promise<string> {
    const renewedAt = await settle((transaction) => (
      options.persistence.renewBatchClaim(transaction, {
        cleanupBatchId,
        claimUpdatedAt,
        renewedAt: laterThan(now(), claimUpdatedAt),
      })
    ));
    if (renewedAt === null) throw new PublicationCleanupFenceLostError();
    return renewedAt;
  }

  async function releaseCleanupClaim(
    cleanupBatchId: string,
    claimUpdatedAt: string,
    failure: PublicationFailureV1,
  ): Promise<void> {
    const changed = await settle((transaction) => (
      options.persistence.recordBatchFailure(transaction, {
        cleanupBatchId,
        claimUpdatedAt,
        failure,
        failedAt: laterThan(now(), claimUpdatedAt),
      })
    ));
    if (!changed) throw new PublicationCleanupFenceLostError();
  }

  async function processItem(
    cleanupBatchId: string,
    claimUpdatedAt: string,
    rawItem: BlobCleanupItemDataV1,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<CleanupItemOutcome> {
    let item = blobCleanupItemDataSchemaV1.parse(rawItem);
    const bounded = createItemSignal(budget);
    try {
      const authority = await settle((transaction) => (
        options.persistence.assertItemDeletable(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
        })
      ));
      if (authority === 'fence_lost') throw new PublicationCleanupFenceLostError();
      if (authority === 'blocked') {
        throw new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
      }
      bounded.signal.throwIfAborted();

      const pathname = objectPathname(item);
      const store = item.store === 'public'
        ? options.blobPlatform.publicStore
        : options.blobPlatform.privateStore;
      if (item.destination === null) {
        const metadata = await store.head(pathname, { signal: bounded.signal });
        if (metadata === null) {
          const deletedAt = laterThan(now(), item.updatedAt);
          const changed = await settle((transaction) => (
            options.persistence.recordItemDeleted(transaction, {
              cleanupBatchId,
              cleanupItemId: item.cleanupItemId,
              claimUpdatedAt,
              expectedAttemptCount: item.attemptCount,
              deletedAt,
            })
          ));
          if (!changed) throw new PublicationCleanupFenceLostError();
          return Object.freeze({ ok: true });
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
        const claimedItem = await settle(async (transaction) => {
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
        const deleting = await settle((transaction) => (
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
        throw new PublicationCleanupSettlementError(
          new Error('Publication cleanup item was not durably claimed'),
        );
      }
      const identity = contentIdentity(item);
      if (item.object.kind === 'asset' && item.store === 'public') {
        // Derived objects go first: a failure here leaves the image and its
        // item in place, so the retry still knows what to remove.
        for (const derived of buildReleaseImageDerivedBlobPathnames(pathname)) {
          await store.delete(derived, { signal: bounded.signal });
        }
      }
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
      const changed = await settle((transaction) => (
        options.persistence.recordItemDeleted(transaction, {
          cleanupBatchId,
          cleanupItemId: item.cleanupItemId,
          claimUpdatedAt,
          expectedAttemptCount: item.attemptCount,
          deletedAt,
        })
      ));
      if (!changed) throw new PublicationCleanupFenceLostError();
      return Object.freeze({ ok: true });
    } catch (error) {
      if (budget.signal?.aborted) {
        throw new PublicationCleanupDeadlineError({ cause: error });
      }
      if (
        error instanceof PublicationCleanupFenceLostError
        || error instanceof PublicationCleanupSettlementError
      ) {
        throw error;
      }
      return recordFailure(cleanupBatchId, claimUpdatedAt, item, error);
    } finally {
      bounded.dispose();
    }
  }

  async function processWaiting(
    claim: Extract<PublicationCleanupClaim, { kind: 'waiting' }>,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<WorkshopPublicationCleanupExecutionResult> {
    let claimUpdatedAt = claim.claimUpdatedAt;
    if (claim.workflowRuns.length === 0) {
      throw new PublicationCleanupSettlementError(
        new Error('Waiting publication cleanup batch has no active Workflow runs'),
      );
    }
    const terminalRunIds: string[] = [];
    let hasActiveRuns = false;
    for (
      let offset = 0;
      offset < claim.workflowRuns.length;
      offset += CLEANUP_ITEM_CONCURRENCY
    ) {
      if (!canStartItemWave(budget, now)) {
        throw new PublicationCleanupDeadlineError();
      }
      claimUpdatedAt = await renewClaim(claim.cleanupBatchId, claimUpdatedAt);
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
          if (TERMINAL_WORKFLOW_STATUSES.has(
            status as 'completed' | 'failed' | 'cancelled',
          )) return workflowRunId;
          hasActiveRuns = true;
          return null;
        }, { concurrency: CLEANUP_ITEM_CONCURRENCY });
        terminalRunIds.push(...statuses.filter(
          (workflowRunId): workflowRunId is string => workflowRunId !== null,
        ));
      } finally {
        bounded.dispose();
      }
      if (hasActiveRuns) break;
    }
    if (terminalRunIds.length > 0) {
      const changed = await settle((transaction) => (
        options.persistence.recordWorkflowRunsTerminal(transaction, {
          cleanupBatchId: claim.cleanupBatchId,
          claimUpdatedAt,
          workflowRunIds: terminalRunIds,
          terminalAt: laterThan(now(), claimUpdatedAt),
        })
      ));
      if (!changed) throw new PublicationCleanupFenceLostError();
    }
    return hasActiveRuns
      ? Object.freeze({ status: 'workflow_wait' })
      : Object.freeze({ status: 'continue' });
  }

  async function processCleanup(
    claim: Extract<PublicationCleanupClaim, { kind: 'cleanup' }>,
    budget: PublicationCleanupExecutionBudget,
  ): Promise<WorkshopPublicationCleanupExecutionResult> {
    let claimUpdatedAt = claim.claimUpdatedAt;
    for (
      let offset = 0;
      offset < claim.items.length;
      offset += CLEANUP_ITEM_CONCURRENCY
    ) {
      if (!canStartItemWave(budget, now)) {
        throw new PublicationCleanupDeadlineError();
      }
      claimUpdatedAt = await renewClaim(claim.cleanupBatchId, claimUpdatedAt);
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
      const failures = results.filter(
        (result): result is Extract<CleanupItemOutcome, { ok: false }> => !result.ok,
      );
      const firstFailure = failures.find(({ failure }) => !failure.retryable)
        ?? failures[0];
      if (firstFailure) {
        reportWorkshopFailure(firstFailure.cause, {
          level: firstFailure.failure.retryable ? 'warning' : 'error',
          boundary: 'maintenance',
          subsystem: 'publication',
          operation: 'cleanup_publication_objects',
          workItemId: claim.cleanupBatchId,
          ...(firstFailure.attemptCount > 0 ? { attempt: firstFailure.attemptCount } : {}),
          retryable: firstFailure.failure.retryable,
          errorProjection: {
            kind: 'PublicationCleanupError',
            code: firstFailure.failure.code,
            classification: firstFailure.failure.classification,
            retryable: firstFailure.failure.retryable,
            counters: {
              claimedItems: claim.items.length,
              attemptedItems: offset + results.length,
              completedItems: offset + results.length - failures.length,
              failedItems: failures.length,
              concurrency: CLEANUP_ITEM_CONCURRENCY,
            },
          },
        });
        await releaseCleanupClaim(
          claim.cleanupBatchId,
          claimUpdatedAt,
          firstFailure.failure,
        );
        if (!firstFailure.failure.retryable) {
          return Object.freeze({ status: 'terminal' });
        }
        const retryTimes = failures.flatMap(({ failure, nextAttemptAt }) => (
          failure.retryable && nextAttemptAt !== null ? [Date.parse(nextAttemptAt)] : []
        ));
        if (retryTimes.length === 0) {
          throw new PublicationCleanupSettlementError(
            new Error('Retryable publication cleanup failure has no next attempt time'),
          );
        }
        return Object.freeze({
          status: 'retryable',
          nextAttemptAt: new Date(Math.min(...retryTimes)).toISOString(),
        });
      }
    }

    if (claim.hasMoreItems || claim.nextAttemptAt !== null) {
      await releaseCleanupClaim(
        claim.cleanupBatchId,
        claimUpdatedAt,
        PUBLICATION_CLEANUP_INCOMPLETE_FAILURE,
      );
      return claim.hasMoreItems
        ? Object.freeze({ status: 'continue' })
        : Object.freeze({ status: 'not_due', nextAttemptAt: claim.nextAttemptAt! });
    }

    const completion = await settle((transaction) => (
      options.persistence.completeBatch(transaction, {
        cleanupBatchId: claim.cleanupBatchId,
        claimUpdatedAt,
        completedAt: laterThan(now(), claimUpdatedAt),
      })
    ));
    if (completion === 'fence_lost') throw new PublicationCleanupFenceLostError();
    if (completion === 'incomplete') {
      return Object.freeze({ status: 'continue' });
    }
    return Object.freeze({ status: 'completed' });
  }

  return Object.freeze({
    async runCleanupById(rawCleanupBatchId, budget) {
      const cleanupBatchId = cleanupBatchIdSchema.parse(rawCleanupBatchId);
      if (
        !Number.isSafeInteger(budget.deadlineAt)
        || budget.deadlineAt <= 0
      ) {
        throw new RangeError('Publication cleanup deadline must be a positive epoch time');
      }
      if (
        budget.signal?.aborted
        || remainingTimeMs(budget, now)
          < CLEANUP_BATCH_BLOB_BUDGET_MS + CLEANUP_SETTLE_RESERVE_MS
      ) {
        throw new PublicationCleanupDeadlineError();
      }
      const claimed = now();
      const claim = await settle((transaction) => (
        options.persistence.claimBatch(transaction, {
          cleanupBatchId,
          environment: options.blobPlatform.environment,
          maxItemsPerBatch: CLEANUP_ITEMS_PER_BATCH_CLAIM,
          maxWorkflowRunsPerBatch: CLEANUP_WORKFLOW_RUNS_PER_BATCH_CLAIM,
          claimedAt: claimed.toISOString(),
          staleBefore: new Date(claimed.getTime() - CLEANUP_BATCH_STALE_MS).toISOString(),
        })
      ));
      if (claim.kind === 'completed') return Object.freeze({ status: 'completed' });
      if (claim.kind === 'terminal' || claim.kind === 'blocked') {
        return Object.freeze({ status: 'terminal' });
      }
      if (claim.kind === 'not_due') {
        return Object.freeze({ status: 'not_due', nextAttemptAt: claim.nextAttemptAt });
      }
      if (claim.kind === 'lease_held') {
        return Object.freeze({ status: 'lease_held', retryAt: claim.retryAt });
      }
      return claim.kind === 'waiting'
        ? processWaiting(claim, budget)
        : processCleanup(claim, budget);
    },
  });
}
