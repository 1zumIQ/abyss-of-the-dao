import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { sendWorkshopCleanupQueueMessage } from '#workshop/provider/cleanup-queues';
import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
  WORKSHOP_CLEANUP_OUTBOX_TOPICS,
  WORKSHOP_CLEANUP_TOPIC_OWNERS,
  type WorkshopCleanupOutboxTopic,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type {
  WorkshopImageAssetMaintenanceOperations,
  WorkshopImageCleanupResult,
} from '@daoyuan/assets/server/maintenance-operations';
import type {
  WorkshopPublicationCleanupService,
} from '@daoyuan/publication/server/cleanup-service';
import type { ScriptReviewReportCleanupService } from '@daoyuan/script-review/server/report-cleanup';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';
import { queueDeliveryFailure } from '@daoyuan/workshop-observability/server/queue-delivery';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { readFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';

import {
  WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES,
  workshopCleanupQueueNames,
  type WorkshopCleanupDeploymentEnvironment,
} from './cleanup-queue-topology';
import {
  retryWorkshopQueueUntil,
  type WorkshopCloudflareQueueBatch,
  type WorkshopCloudflareQueueMessage,
} from './queue-consumer';

const INFRASTRUCTURE_RETRY_SECONDS = 60;
const PUBLICATION_WORK_WINDOW_MS = 2 * 60 * 1_000;
const PUBLICATION_WORKFLOW_POLL_SECONDS = 60;

type WorkshopCleanupQueueSender = typeof sendWorkshopCleanupQueueMessage;

/**
 * How a delivered message settles. `handoff` sends a fresh copy and acknowledges
 * this one, so DB-authoritative waits do not spend Queue retries; `retry`
 * redelivers this message and counts as a failed attempt.
 */
type CleanupDecision =
  | Readonly<{ kind: 'ack' }>
  | Readonly<{ kind: 'handoff'; delaySeconds?: number }>
  | Readonly<{
    kind: 'retry';
    retryAfterMs?: number;
    /** A failure the service settled as retryable; reported before the retry. */
    failure?: Readonly<{ cause: unknown; errorProjection: SanitizedWorkshopError }>;
  }>;

/** Where a delivery failed: before, inside or after the owning service's work. */
type CleanupDeliveryStage = 'decode_message' | 'cleanup_run' | 'queue_handoff';

type CleanupLane<Service, Data> = Readonly<{
  topic: WorkshopCleanupOutboxTopic;
  concurrency: number;
  decode(body: unknown): Readonly<{ data: Data }>;
  workItemId(data: Data): string;
  run(service: Service, workItemId: string, now: () => number): Effect.Effect<CleanupDecision, unknown>;
}>;

const ACK: CleanupDecision = Object.freeze({ kind: 'ack' });

/**
 * A delivery whose body this version cannot decode. Its tag and reason name
 * the delivery's failure record; the decoder's issues are its cause.
 */
class CleanupQueueMessageRejected extends Error {
  readonly _tag = 'CleanupQueueMessageRejected';
  readonly reason = 'message_invalid';

  constructor(topic: WorkshopCleanupOutboxTopic, options?: ErrorOptions) {
    super(`Workshop ${topic} Queue message is invalid`, options);
    this.name = 'CleanupQueueMessageRejected';
  }
}

/** The service reported each attempt itself and asked for another, and the queue has none left. */
class CleanupQueueDeliveriesExhausted extends Error {
  readonly _tag = 'CleanupQueueDeliveriesExhausted';
  readonly reason = 'deliveries_exhausted';

  constructor(topic: WorkshopCleanupOutboxTopic, options?: ErrorOptions) {
    super(`Workshop ${topic} Queue message was not completed within its deliveries`, options);
    this.name = 'CleanupQueueDeliveriesExhausted';
  }
}

function decodeDelivery<Service, Data>(
  lane: CleanupLane<Service, Data>,
  body: unknown,
): Readonly<{ data: Data }> {
  try {
    return lane.decode(body);
  } catch (error) {
    throw new CleanupQueueMessageRejected(lane.topic, { cause: error });
  }
}

function assetDecision(result: WorkshopImageCleanupResult, now: number): CleanupDecision {
  switch (result.status) {
    case 'completed':
    case 'terminal':
      return ACK;
    case 'not_due':
      return { kind: 'handoff', delaySeconds: retryWorkshopQueueUntil(result.retryAt, now) };
    case 'retryable':
      return {
        kind: 'retry',
        failure: {
          cause: result.failure.cause,
          errorProjection: {
            kind: 'PrivateImageGcFailure',
            code: 'BLOB_DELETE_FAILED',
            phase: result.failure.phase,
            retryable: true,
          },
        },
      };
  }
}

const assetExpiryLane: CleanupLane<
  WorkshopImageAssetMaintenanceOperations,
  ReturnType<typeof assetExpiryMessageCodec.decode>['data']
> = {
  topic: 'asset_expiry',
  concurrency: 4,
  decode: assetExpiryMessageCodec.decode,
  workItemId: data => data.uploadIntentId,
  run: (service, uploadIntentId, now) => portStep(() => service.runExpiryCleanup(uploadIntentId)).pipe(
    Effect.map((result) => assetDecision(result, now())),
  ),
};

const assetGcLane: CleanupLane<
  WorkshopImageAssetMaintenanceOperations,
  ReturnType<typeof assetGcMessageCodec.decode>['data']
> = {
  topic: 'asset_gc',
  concurrency: 4,
  decode: assetGcMessageCodec.decode,
  workItemId: data => data.privateObjectId,
  run: (service, privateObjectId, now) => portStep(() => service.runGcCleanup(privateObjectId)).pipe(
    Effect.map((result) => assetDecision(result, now())),
  ),
};

const publicationCleanupLane: CleanupLane<
  WorkshopPublicationCleanupService,
  ReturnType<typeof publicationCleanupMessageCodec.decode>['data']
> = {
  topic: 'publication_cleanup',
  concurrency: 2,
  decode: publicationCleanupMessageCodec.decode,
  workItemId: data => data.cleanupBatchId,
  run: (service, cleanupBatchId, now) => portStep(() => service.runCleanupById(
    cleanupBatchId,
    { deadlineAt: now() + PUBLICATION_WORK_WINDOW_MS },
  )).pipe(Effect.map((result): CleanupDecision => {
    switch (result.status) {
      case 'completed':
      case 'terminal':
        return ACK;
      case 'continue':
        return { kind: 'handoff' };
      case 'workflow_wait':
        return { kind: 'handoff', delaySeconds: PUBLICATION_WORKFLOW_POLL_SECONDS };
      case 'retryable':
        return { kind: 'retry', retryAfterMs: result.retryAfterMs };
    }
  })),
};

const scriptReviewReportCleanupLane: CleanupLane<
  ScriptReviewReportCleanupService,
  ReturnType<typeof scriptReviewReportCleanupMessageCodec.decode>['data']
> = {
  topic: 'script_review_report_cleanup',
  concurrency: 2,
  decode: scriptReviewReportCleanupMessageCodec.decode,
  workItemId: data => data.packageRecordId,
  run: (service, packageRecordId) => portStep(() => service.runCleanup(packageRecordId)).pipe(Effect.map((result): CleanupDecision => {
    switch (result.status) {
      case 'completed':
        return ACK;
      case 'continue':
        return { kind: 'handoff' };
      case 'retryable':
        return {
          kind: 'retry',
          failure: {
            cause: result.failure.cause,
            errorProjection: {
              kind: 'ScriptReviewReportCleanupFailure',
              code: result.failure.code,
              retryable: true,
            },
          },
        };
    }
  })),
};

function consumeCleanupBatch<Service, Data>(
  lane: CleanupLane<Service, Data>,
  batch: WorkshopCloudflareQueueBatch,
  getService: () => Service,
  now: () => number = Date.now,
  sendQueueMessage: WorkshopCleanupQueueSender = sendWorkshopCleanupQueueMessage,
): Promise<void> {
  let service: Service | undefined;
  const deliver = (message: WorkshopCloudflareQueueMessage) => {
    let workItemId: string | undefined;
    let stage: CleanupDeliveryStage = 'decode_message';
    const failureContext = (error: unknown) => ({
      boundary: 'maintenance' as const,
      subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[lane.topic],
      operation: `consume_${lane.topic}`,
      ...queueDeliveryFailure(error, {
        messageId: message.id,
        attempts: message.attempts,
        maxRetries: WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES[lane.topic],
        workItemId,
      }),
    });
    return Effect.gen(function* () {
      const envelope = decodeDelivery(lane, message.body);
      const id = lane.workItemId(envelope.data);
      workItemId = id;
      stage = 'cleanup_run';
      const current = service ??= getService();
      // One span per delivery; Queue retries appear as separate attempts.
      const decision = yield* portStep(() => traceOperation(
        `workshop.cleanup.${lane.topic}`,
        () => runPromise(lane.run(current, id, now)),
        { 'daoyuan.attempt': message.attempts },
      ));
      if (decision.kind === 'retry') {
        if (decision.failure !== undefined) {
          const context = failureContext(decision.failure.cause);
          reportWorkshopFailure(decision.failure.cause, {
            ...context,
            // The service settled it as transient; only running out of deliveries makes it an error.
            level: context.terminal ? 'error' : 'warning',
            retryable: true,
            errorProjection: decision.failure.errorProjection,
          });
        } else if (message.attempts > WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES[lane.topic]) {
          const exhausted = new CleanupQueueDeliveriesExhausted(lane.topic);
          reportWorkshopFailure(exhausted, { ...failureContext(exhausted), retryable: true });
        }
        // The domain due time when the service knows one; otherwise the fixed fallback.
        const deliveredAt = now();
        message.retry({
          delaySeconds: decision.retryAfterMs === undefined
            ? INFRASTRUCTURE_RETRY_SECONDS
            : retryWorkshopQueueUntil(new Date(deliveredAt + decision.retryAfterMs), deliveredAt),
        });
        return;
      }
      // The service's work for this delivery has settled; only the follow-up remains.
      stage = 'queue_handoff';
      if (decision.kind === 'handoff') {
        // Re-send the decoded envelope: writers emit only the current version.
        yield* portStep(() => sendQueueMessage(
          lane.topic,
          envelope,
          decision.delaySeconds === undefined ? {} : { delaySeconds: decision.delaySeconds },
        ));
      }
      message.ack();
    }).pipe(
      // A delivery that throws is retried and reported like one that fails.
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => Effect.sync(() => {
        reportWorkshopFailure(error, {
          ...failureContext(error),
          errorProjection: {
            // A tagged error names itself; any other failure groups by its exception.
            ...projectWorkshopError(error),
            // A deeper phase recorded by the service names the failed step inside the run.
            phase: stage === 'cleanup_run' ? readFailurePhase(error)?.phase ?? stage : stage,
            counters: { batchMessages: batch.messages.length, concurrency: lane.concurrency },
          },
        });
        message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
      })),
    );
  };
  return runPromise(Effect.forEach(batch.messages, deliver, { concurrency: lane.concurrency, discard: true }));
}

export function handleAssetExpiryBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceOperations,
  now?: () => number,
  sendQueueMessage?: WorkshopCleanupQueueSender,
): Promise<void> {
  return consumeCleanupBatch(assetExpiryLane, batch, getService, now, sendQueueMessage);
}

export function handleAssetGcBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceOperations,
  now?: () => number,
  sendQueueMessage?: WorkshopCleanupQueueSender,
): Promise<void> {
  return consumeCleanupBatch(assetGcLane, batch, getService, now, sendQueueMessage);
}

export function handlePublicationCleanupBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopPublicationCleanupService,
  now?: () => number,
  sendQueueMessage?: WorkshopCleanupQueueSender,
): Promise<void> {
  return consumeCleanupBatch(publicationCleanupLane, batch, getService, now, sendQueueMessage);
}

export function handleScriptReviewReportCleanupBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => ScriptReviewReportCleanupService,
  now?: () => number,
  sendQueueMessage?: WorkshopCleanupQueueSender,
): Promise<void> {
  return consumeCleanupBatch(scriptReviewReportCleanupLane, batch, getService, now, sendQueueMessage);
}

function requireDeploymentEnvironment(
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
): WorkshopCleanupDeploymentEnvironment {
  const value = environment.DAOYUAN_ENVIRONMENT;
  if (value === 'preview' || value === 'production') return value;
  throw new Error('Workshop cleanup Queue consumer environment is invalid');
}

type CleanupRouteDependencies = Readonly<{
  getAssetService: () => WorkshopImageAssetMaintenanceOperations;
  getPublicationService: () => WorkshopPublicationCleanupService;
  getScriptReviewReportCleanupService: () => ScriptReviewReportCleanupService;
  now?: () => number;
  sendQueueMessage?: WorkshopCleanupQueueSender;
}>;

/** One consumer per topic; a topic without one does not compile. */
const CLEANUP_BATCH_HANDLERS = Object.freeze({
  asset_expiry: (batch, { getAssetService, now, sendQueueMessage }) => (
    handleAssetExpiryBatch(batch, getAssetService, now, sendQueueMessage)
  ),
  asset_gc: (batch, { getAssetService, now, sendQueueMessage }) => (
    handleAssetGcBatch(batch, getAssetService, now, sendQueueMessage)
  ),
  publication_cleanup: (batch, { getPublicationService, now, sendQueueMessage }) => (
    handlePublicationCleanupBatch(batch, getPublicationService, now, sendQueueMessage)
  ),
  script_review_report_cleanup: (batch, { getScriptReviewReportCleanupService, now, sendQueueMessage }) => (
    handleScriptReviewReportCleanupBatch(batch, getScriptReviewReportCleanupService, now, sendQueueMessage)
  ),
} satisfies Readonly<Record<
  WorkshopCleanupOutboxTopic,
  (batch: WorkshopCloudflareQueueBatch, dependencies: CleanupRouteDependencies) => Promise<void>
>>);

export function routeWorkshopCleanupQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  dependencies: CleanupRouteDependencies,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const queueNames = workshopCleanupQueueNames[requireDeploymentEnvironment(environment)];
    const topic = WORKSHOP_CLEANUP_OUTBOX_TOPICS.find((candidate) => queueNames[candidate] === batch.queue);
    if (topic === undefined) return yield* Effect.fail(new Error('Workshop cleanup Queue source is invalid'));
    yield* portStep(() => CLEANUP_BATCH_HANDLERS[topic](batch, dependencies));
  }));
}
