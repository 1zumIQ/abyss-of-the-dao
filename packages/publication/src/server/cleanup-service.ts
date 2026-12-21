import 'server-only';

import { z } from 'zod';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupObjectUrlV1,
  blobCleanupObjectDestinationSchemaV1,
  type BlobCleanupItemDataV1,
  type BlobCleanupObjectDestinationV1,
} from '@daoyuan/publication/domain';
import {
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import {
  asServerOwnedPathname,
  buildReleaseImageDerivedBlobPathnames,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';
import {
  workshopPublicDownloadUrl,
} from '@daoyuan/domain/assets/object-url';

import { portStep } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { failWithRecordedDefects } from '@daoyuan/monitoring/effect';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { classifyPublicationFailure } from './errors';
import {
  deleteVerifiedPublicationObject,
  PublicationObjectStorageError,
  readVerifiedPublicationSource,
} from './object-storage';

const workflowStatusSchema = z.enum([
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
  'unknown',
]);
/** A Workflow run's cleanup-relevant status; `unknown` means the provider could not say yet, so cleanup keeps waiting. */
export type PublicationCleanupWorkflowStatus = z.infer<typeof workflowStatusSchema>;
const TERMINAL_WORKFLOW_STATUSES = new Set([
  'completed',
  'failed',
  'cancelled',
]);

const CLEANUP_ITEM_TIMEOUT_MS = 45 * 1_000;
const CLEANUP_ITEM_CONCURRENCY = 2;
const CLEANUP_ITEMS_PER_DELIVERY = 4;
const CLEANUP_WORKFLOW_RUNS_PER_DELIVERY = 4;
const CLEANUP_SETTLE_RESERVE_MS = 15 * 1_000;
const CLEANUP_WAVES_PER_DELIVERY = Math.ceil(
  CLEANUP_ITEMS_PER_DELIVERY / CLEANUP_ITEM_CONCURRENCY,
);
const CLEANUP_BATCH_BLOB_BUDGET_MS = CLEANUP_WAVES_PER_DELIVERY * CLEANUP_ITEM_TIMEOUT_MS;

type WorkshopPublicationCleanupExecutionResult =
  | Readonly<{ status: 'completed' | 'terminal' | 'continue' | 'workflow_wait' }>
  | Readonly<{ status: 'retryable'; retryAfterMs?: number }>;

export type PublicationCleanupWork =
  | Readonly<{ kind: 'completed' }>
  | Readonly<{ kind: 'terminal' }>
  | Readonly<{ kind: 'waiting'; workflowRunIds: readonly string[] }>
  | Readonly<{
      kind: 'cleanup';
      items: readonly BlobCleanupItemDataV1[];
      hasMoreItems: boolean;
    }>;

type BatchUpdate = Readonly<{ cleanupBatchId: string; now: Date }>;
type ItemUpdate = BatchUpdate & Readonly<{ cleanupItemId: string }>;

export interface WorkshopPublicationCleanupRuntimePersistence<Transaction> {
  readBatch(transaction: Transaction, input: BatchUpdate & Readonly<{
    environment: 'preview' | 'production';
    maxItems: number;
    maxWorkflowRuns: number;
  }>): Promise<PublicationCleanupWork>;
  forgetTerminalWorkflowRuns(transaction: Transaction, input: BatchUpdate & Readonly<{
    workflowRunIds: readonly string[];
  }>): Promise<void>;
  freezeItemDestination(transaction: Transaction, input: ItemUpdate & Readonly<{
    destination: BlobCleanupObjectDestinationV1;
  }>): Promise<BlobCleanupObjectDestinationV1 | null>;
  recordItemDeleted(transaction: Transaction, input: ItemUpdate): Promise<void>;
  completeBatch(transaction: Transaction, input: BatchUpdate): Promise<'completed' | 'continue' | 'terminal'>;
  recordBatchFailure(transaction: Transaction, input: ItemUpdate & Readonly<{
    failure: PublicationFailureV1;
  }>): Promise<boolean>;
}

export type PublicationCleanupWorkflowStatusPort = Readonly<{
  readStatus: (workflowRunId: string) => Promise<PublicationCleanupWorkflowStatus>;
}>;

type PublicationCleanupExecutionBudget = Readonly<{
  deadlineAt: number;
}>;

type CreateWorkshopPublicationCleanupServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopPublicationCleanupRuntimePersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  blobPlatform: WorkshopBlobPlatformPort;
  workflow: PublicationCleanupWorkflowStatusPort;
  now?: () => Date;
  /** Runs the per-item and workflow-poll deadlines; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

export type WorkshopPublicationCleanupService = Readonly<{
  runCleanupById: (
    cleanupBatchId: string,
    budget: PublicationCleanupExecutionBudget,
  ) => Promise<WorkshopPublicationCleanupExecutionResult>;
}>;

/**
 * Splits items into waves that never name one object twice. Publications of
 * one deleted package may each hand off the same package-shared image; the
 * first item deletes it and the later ones then record that it is gone.
 */
function cleanupWaves(
  items: readonly BlobCleanupItemDataV1[],
): readonly (readonly BlobCleanupItemDataV1[])[] {
  const waves: BlobCleanupItemDataV1[][] = [];
  let remaining = [...items];
  while (remaining.length > 0) {
    const wave: BlobCleanupItemDataV1[] = [];
    const objects = new Set<string>();
    const deferred: BlobCleanupItemDataV1[] = [];
    for (const item of remaining) {
      const object = `${item.store}:${item.pathname}`;
      if (wave.length < CLEANUP_ITEM_CONCURRENCY && !objects.has(object)) {
        objects.add(object);
        wave.push(item);
      } else {
        deferred.push(item);
      }
    }
    waves.push(wave);
    remaining = deferred;
  }
  return waves;
}

class PublicationCleanupDeadlineError extends Error {
  constructor(options?: ErrorOptions) {
    super('Publication cleanup reached its bounded execution deadline', options);
    this.name = 'PublicationCleanupDeadlineError';
  }
}

/**
 * One cleanup item or Workflow poll ran past its deadline: the abort reason of
 * its storage signal. Its `name` is `TimeoutError`, as the platform deadline's
 * was, so records classify it as a network timeout exactly as before.
 */
class PublicationCleanupItemTimedOut extends Error {
  readonly _tag = 'PublicationCleanupItemTimedOut';

  constructor(readonly operation: string, readonly timeoutMs: number, options?: ErrorOptions) {
    super(`Publication cleanup ${operation} exceeded ${timeoutMs} ms`, options);
    this.name = 'TimeoutError';
  }
}

class PublicationCleanupSettlementError extends Error {
  constructor(cause: unknown) {
    super('Publication cleanup settlement is uncertain', { cause });
    this.name = 'PublicationCleanupSettlementError';
  }
}

type CleanupItemFailure = Readonly<{
  cleanupItemId: string;
  failure: PublicationFailureV1;
  retryAfterMs?: number;
  cause: unknown;
}>;

function remainingTimeMs(
  budget: PublicationCleanupExecutionBudget,
  now: () => Date,
): number {
  return Math.max(0, budget.deadlineAt - now().getTime());
}

/**
 * Settles with the first of `operation` and the abort of `signal`. The
 * operation takes no signal, so an abort leaves it running unobserved.
 */
function raceWithSignal<Result>(
  operation: () => Promise<Result>,
  signal: AbortSignal,
): Effect.Effect<Result, unknown> {
  if (signal.aborted) return Effect.fail(signal.reason);
  return Effect.raceFirst(portStep(operation), Effect.callback<never, PublicationCleanupDeadlineError>((resume) => {
    const abort = () => resume(Effect.fail(new PublicationCleanupDeadlineError({ cause: signal.reason })));
    signal.addEventListener('abort', abort, { once: true });
    return Effect.sync(() => signal.removeEventListener('abort', abort));
  }));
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
      ? WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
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
  const runner = options.runner ?? liveRunner;

  /**
   * Bounds one item's or one poll's storage and workflow calls: the deadline
   * aborts their signal and does not interrupt `work`, so its settlement
   * always completes.
   */
  function withinItemDeadline<Result, Failure>(
    operation: string,
    work: (signal: AbortSignal) => Effect.Effect<Result, Failure>,
  ): Effect.Effect<Result, Failure> {
    return Effect.gen(function* () {
      const deadline = new AbortController();
      yield* Effect.forkScoped(Effect.sleep(Duration.millis(CLEANUP_ITEM_TIMEOUT_MS)).pipe(
        Effect.andThen(Effect.sync(() => deadline.abort(
          new PublicationCleanupItemTimedOut(operation, CLEANUP_ITEM_TIMEOUT_MS),
        ))),
      ));
      return yield* work(deadline.signal);
    }).pipe(Effect.scoped, Effect.withSpan(`publication.${operation}`));
  }

  function settle<Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ): Effect.Effect<Result, PublicationCleanupSettlementError> {
    return portStep(() => options.runTransaction(operation)).pipe(
      Effect.mapError((error) => new PublicationCleanupSettlementError(error)),
    );
  }

  const processItem = Effect.fn('publication.process-item')(function* (
    cleanupBatchId: string,
    item: BlobCleanupItemDataV1,
  ): Effect.fn.Return<CleanupItemFailure | null, unknown> {
    return yield* withinItemDeadline('publication_cleanup_item', signal => processItemWithin(cleanupBatchId, item, signal));
  });

  const processItemWithin = Effect.fn('publication.process-item-within')(function* (
    cleanupBatchId: string,
    item: BlobCleanupItemDataV1,
    signal: AbortSignal,
  ): Effect.fn.Return<CleanupItemFailure | null, unknown> {
    return yield* Effect.gen(function* () {
      // The repository's cleanup item decoder has checked the exact owner and pathname.
      const pathname = asServerOwnedPathname(item.pathname);
      const identity = contentIdentity(item);
      const store = item.store === 'public'
        ? options.blobPlatform.publicStore
        : options.blobPlatform.privateStore;
      let destination = item.destination;
      if (destination === null) {
        const metadata = yield* portStep<WorkshopBlobMetadata | null>(() => store.head(pathname, { signal }));
        if (metadata === null) {
          yield* settle(transaction => options.persistence.recordItemDeleted(transaction, {
            cleanupBatchId, cleanupItemId: item.cleanupItemId, now: now(),
          }));
          return null;
        }
        const recovered = recoveredDestination(item, metadata);
        const source = { pathname, ...identity, etag: recovered.etag };
        yield* readVerifiedPublicationSource(store, recovered.store === 'public'
          ? { ...source, url: recovered.url, downloadUrl: recovered.downloadUrl }
          : source, signal);
        signal.throwIfAborted();
        const frozen = yield* settle(transaction => options.persistence.freezeItemDestination(
          transaction, { cleanupBatchId, cleanupItemId: item.cleanupItemId, destination: recovered, now: now() },
        ));
        if (!frozen) return null; // Another delivery settled the item or batch.
        destination = frozen;
      }
      if (item.object.kind === 'asset' && item.store === 'public') {
        // Derived objects go first: a failure here leaves the image and its
        // item in place, so the retry still knows what to remove.
        for (const derived of buildReleaseImageDerivedBlobPathnames(pathname)) {
          yield* portStep(() => store.delete(derived, { signal }));
        }
      }
      const stored = { pathname, ...identity, etag: destination.etag };
      yield* deleteVerifiedPublicationObject({
        store,
        identity: destination.store === 'public'
          ? { ...stored, url: destination.url, downloadUrl: destination.downloadUrl }
          : stored,
        signal,
      });
      yield* settle(transaction => options.persistence.recordItemDeleted(transaction, {
        cleanupBatchId, cleanupItemId: item.cleanupItemId, now: now(),
      }));
      return null;
    }).pipe(
      failWithRecordedDefects,
      Effect.catch((error): Effect.Effect<CleanupItemFailure, unknown> => {
        if (error instanceof PublicationCleanupSettlementError) return Effect.fail(error);
        // A concurrent delivery can remove the object between HEAD and GET.
        // Re-read on Queue retry; a persistent identity mismatch still fails closed.
        if (error instanceof PublicationObjectStorageError && error.code === 'OBJECT_NOT_FOUND') {
          return Effect.fail(error);
        }
        return Effect.succeed({
          cleanupItemId: item.cleanupItemId,
          cause: error,
          ...classifyPublicationFailure('cleanup', error),
        });
      }),
    );
  });

  const processWaiting = Effect.fn('publication.process-waiting')(function* (
    cleanupBatchId: string,
    workflowRunIds: readonly string[],
  ): Effect.fn.Return<WorkshopPublicationCleanupExecutionResult, unknown> {
    const polled = yield* withinItemDeadline('publication_cleanup_workflow_poll', signal => Effect.forEach(
      workflowRunIds,
      (workflowRunId) => raceWithSignal(() => options.workflow.readStatus(workflowRunId), signal).pipe(
        Effect.map((status) => TERMINAL_WORKFLOW_STATUSES.has(workflowStatusSchema.parse(status)) ? workflowRunId : null),
      ),
      { concurrency: CLEANUP_ITEM_CONCURRENCY },
    ));
    const terminalIds = polled.filter(id => id !== null);
    if (terminalIds.length > 0) {
      yield* settle(transaction => options.persistence.forgetTerminalWorkflowRuns(transaction, {
        cleanupBatchId, workflowRunIds: terminalIds, now: now(),
      }));
    }
    return { status: terminalIds.length < workflowRunIds.length ? 'workflow_wait' : 'continue' };
  });

  const processCleanup = Effect.fn('publication.process-cleanup')(function* (
    cleanupBatchId: string,
    work: Extract<PublicationCleanupWork, { kind: 'cleanup' }>,
    budget: PublicationCleanupExecutionBudget,
  ): Effect.fn.Return<WorkshopPublicationCleanupExecutionResult, unknown> {
    // Items naming one object take a wave each, so a delivery runs only the
    // waves its Blob budget covers and leaves the rest to the next one.
    const waves = cleanupWaves(work.items);
    for (const wave of waves.slice(0, CLEANUP_WAVES_PER_DELIVERY)) {
      if (remainingTimeMs(budget, now) < CLEANUP_ITEM_TIMEOUT_MS + CLEANUP_SETTLE_RESERVE_MS) {
        return yield* Effect.fail(new PublicationCleanupDeadlineError());
      }
      // Every item of the wave settles before the first failure (in item order) is raised.
      const results = yield* Effect.forEach(
        wave,
        item => Effect.exit(processItem(cleanupBatchId, item)),
        { concurrency: 'unbounded' },
      );
      const failures: CleanupItemFailure[] = [];
      for (const result of results) {
        if (Exit.isFailure(result)) return yield* Effect.failCause(result.cause);
        if (result.value !== null) failures.push(result.value);
      }
      failures.sort((a, b) => Number(a.failure.retryable) - Number(b.failure.retryable));
      for (const failed of failures) {
        const recorded = yield* settle(transaction => options.persistence.recordBatchFailure(transaction, {
          cleanupBatchId, cleanupItemId: failed.cleanupItemId, failure: failed.failure, now: now(),
        }));
        if (!recorded) continue; // A newer settlement already handled this result.
        reportWorkshopFailure(failed.cause, {
          level: failed.failure.retryable ? 'warning' : 'error',
          boundary: 'maintenance',
          subsystem: 'publication',
          operation: 'cleanup_publication_objects',
          workItemId: cleanupBatchId,
          retryable: failed.failure.retryable,
          errorProjection: {
            kind: 'PublicationCleanupError',
            code: failed.failure.code,
            classification: failed.failure.classification,
            retryable: failed.failure.retryable,
          },
        });
        return failed.failure.retryable
          ? { status: 'retryable', retryAfterMs: failed.retryAfterMs }
          : { status: 'terminal' };
      }
    }

    if (work.hasMoreItems || waves.length > CLEANUP_WAVES_PER_DELIVERY) return { status: 'continue' };
    const status = yield* settle(transaction => options.persistence.completeBatch(transaction, {
      cleanupBatchId, now: now(),
    }));
    return { status };
  });

  return Object.freeze({
    runCleanupById(cleanupBatchId, budget) {
      return runPromise(Effect.gen(function* () {
        if (
          !Number.isSafeInteger(budget.deadlineAt)
          || budget.deadlineAt <= 0
        ) {
          return yield* Effect.fail(new RangeError('Publication cleanup deadline must be a positive epoch time'));
        }
        if (
          remainingTimeMs(budget, now)
            < CLEANUP_BATCH_BLOB_BUDGET_MS + CLEANUP_SETTLE_RESERVE_MS
        ) {
          return yield* Effect.fail(new PublicationCleanupDeadlineError());
        }
        const work = yield* settle(transaction => options.persistence.readBatch(transaction, {
          cleanupBatchId,
          environment: options.blobPlatform.environment,
          maxItems: CLEANUP_ITEMS_PER_DELIVERY,
          maxWorkflowRuns: CLEANUP_WORKFLOW_RUNS_PER_DELIVERY,
          now: now(),
        }));
        if (work.kind === 'completed' || work.kind === 'terminal') return { status: work.kind };
        return yield* work.kind === 'waiting'
          ? processWaiting(cleanupBatchId, work.workflowRunIds)
          : processCleanup(cleanupBatchId, work, budget);
      }), { runner });
    },
  });
}
