import 'server-only';

import pMap from 'p-map';

import { sendWorkshopCleanupQueueMessage } from '#workshop/provider/cleanup-queues';
import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
  WORKSHOP_CLEANUP_TOPIC_OWNERS,
  type WorkshopCleanupOutboxTopic,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type {
  WorkshopImageAssetMaintenanceOperations,
  WorkshopImageCleanupResult,
} from '@daoyuan/assets/server/maintenance-operations';
import type {
  WorkshopPublicationCleanupService,
} from '@daoyuan/publication/server';
import type { ScriptReviewReportCleanupService } from '@daoyuan/script-review/server/report-cleanup';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { readFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { traceOperation } from '@daoyuan/monitoring/tracing';

import {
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
    delaySeconds: number;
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
  run(service: Service, data: Data, now: () => number): Promise<CleanupDecision>;
}>;

const ACK: CleanupDecision = Object.freeze({ kind: 'ack' });

function assetDecision(result: WorkshopImageCleanupResult, now: number): CleanupDecision {
  switch (result.status) {
    case 'completed':
    case 'terminal':
      return ACK;
    case 'not_due':
    case 'lease_held':
      return { kind: 'handoff', delaySeconds: retryWorkshopQueueUntil(result.retryAt, now) };
    case 'retryable':
      return {
        kind: 'retry',
        delaySeconds: retryWorkshopQueueUntil(result.retryAt, now),
        ...(result.failure === undefined ? {} : {
          failure: {
            cause: result.failure.cause,
            errorProjection: {
              kind: 'PrivateImageGcFailure',
              code: 'BLOB_DELETE_FAILED',
              phase: result.failure.phase,
              retryable: true,
              counters: { deleteAttempt: result.failure.deleteAttempt },
            },
          },
        }),
      };
  }
}

const assetExpiryLane: CleanupLane<
  WorkshopImageAssetMaintenanceOperations,
  ReturnType<typeof assetExpiryMessageCodec.decode>['data']
> = {
  topic: 'asset_expiry',
  concurrency: 4,
  decode: body => assetExpiryMessageCodec.decode(body),
  workItemId: data => data.uploadIntentId,
  run: async (service, data, now) => assetDecision(
    await service.runExpiryCleanup(data.uploadIntentId),
    now(),
  ),
};

const assetGcLane: CleanupLane<
  WorkshopImageAssetMaintenanceOperations,
  ReturnType<typeof assetGcMessageCodec.decode>['data']
> = {
  topic: 'asset_gc',
  concurrency: 4,
  decode: body => assetGcMessageCodec.decode(body),
  workItemId: data => data.privateObjectId,
  run: async (service, data, now) => assetDecision(
    await service.runGcCleanup(data.privateObjectId),
    now(),
  ),
};

const publicationCleanupLane: CleanupLane<
  WorkshopPublicationCleanupService,
  ReturnType<typeof publicationCleanupMessageCodec.decode>['data']
> = {
  topic: 'publication_cleanup',
  concurrency: 2,
  decode: body => publicationCleanupMessageCodec.decode(body),
  workItemId: data => data.cleanupBatchId,
  async run(service, data, now) {
    const result = await service.runCleanupById(
      data.cleanupBatchId,
      { deadlineAt: now() + PUBLICATION_WORK_WINDOW_MS },
    );
    switch (result.status) {
      case 'completed':
      case 'terminal':
        return ACK;
      case 'continue':
        return { kind: 'handoff' };
      case 'workflow_wait':
        return { kind: 'handoff', delaySeconds: PUBLICATION_WORKFLOW_POLL_SECONDS };
      case 'not_due':
        return { kind: 'handoff', delaySeconds: retryWorkshopQueueUntil(result.nextAttemptAt, now()) };
      case 'lease_held':
        return { kind: 'handoff', delaySeconds: retryWorkshopQueueUntil(result.retryAt, now()) };
      case 'retryable':
        return { kind: 'retry', delaySeconds: retryWorkshopQueueUntil(result.nextAttemptAt, now()) };
    }
  },
};

const scriptReviewReportCleanupLane: CleanupLane<
  ScriptReviewReportCleanupService,
  ReturnType<typeof scriptReviewReportCleanupMessageCodec.decode>['data']
> = {
  topic: 'script_review_report_cleanup',
  concurrency: 2,
  decode: body => scriptReviewReportCleanupMessageCodec.decode(body),
  workItemId: data => data.packageRecordId,
  async run(service, data, now) {
    const result = await service.runCleanup(data.packageRecordId);
    switch (result.status) {
      case 'completed':
        return ACK;
      case 'continue':
        return { kind: 'handoff' };
      case 'not_due':
        return { kind: 'handoff', delaySeconds: retryWorkshopQueueUntil(result.retryAt, now()) };
      case 'retryable':
        return {
          kind: 'retry',
          delaySeconds: retryWorkshopQueueUntil(result.retryAt, now()),
          failure: {
            cause: result.failure.cause,
            errorProjection: {
              kind: 'ScriptReviewReportCleanupFailure',
              code: result.failure.code,
              retryable: true,
              counters: { failureCount: result.failure.failureCount },
            },
          },
        };
    }
  },
};

async function consumeCleanupBatch<Service, Data>(
  lane: CleanupLane<Service, Data>,
  batch: WorkshopCloudflareQueueBatch,
  getService: () => Service,
  now: () => number = Date.now,
  sendQueueMessage: WorkshopCleanupQueueSender = sendWorkshopCleanupQueueMessage,
): Promise<void> {
  let service: Service | undefined;
  await pMap(batch.messages, async (message: WorkshopCloudflareQueueMessage) => {
    let workItemId: string | undefined;
    let stage: CleanupDeliveryStage = 'decode_message';
    try {
      const envelope = lane.decode(message.body);
      workItemId = lane.workItemId(envelope.data);
      stage = 'cleanup_run';
      const current = service ??= getService();
      // One span per delivery; Queue retries appear as separate attempts.
      const decision = await traceOperation(
        `workshop.cleanup.${lane.topic}`,
        () => lane.run(current, envelope.data, now),
        { 'daoyuan.attempt': message.attempts },
      );
      if (decision.kind === 'retry') {
        if (decision.failure !== undefined) {
          reportWorkshopFailure(decision.failure.cause, {
            level: 'warning',
            boundary: 'maintenance',
            subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[lane.topic],
            operation: `consume_${lane.topic}`,
            attempt: message.attempts,
            workItemId,
            retryable: true,
            errorProjection: decision.failure.errorProjection,
          });
        }
        message.retry({ delaySeconds: decision.delaySeconds });
        return;
      }
      // The service's work for this delivery has settled; only the follow-up remains.
      stage = 'queue_handoff';
      if (decision.kind === 'handoff') {
        // Re-send the decoded envelope: writers emit only the current version.
        await sendQueueMessage(
          lane.topic,
          envelope,
          decision.delaySeconds === undefined ? {} : { delaySeconds: decision.delaySeconds },
        );
      }
      message.ack();
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'maintenance',
        subsystem: WORKSHOP_CLEANUP_TOPIC_OWNERS[lane.topic],
        operation: `consume_${lane.topic}`,
        attempt: message.attempts,
        ...(workItemId === undefined ? {} : { workItemId }),
        retryable: true,
        errorProjection: {
          kind: 'UnknownFailure',
          // A deeper phase recorded by the service names the failed step inside the run.
          phase: stage === 'cleanup_run' ? readFailurePhase(error)?.phase ?? stage : stage,
          counters: { batchMessages: batch.messages.length, concurrency: lane.concurrency },
        },
      });
      message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
    }
  }, { concurrency: lane.concurrency });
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

export async function routeWorkshopCleanupQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  dependencies: Readonly<{
    getAssetService: () => WorkshopImageAssetMaintenanceOperations;
    getPublicationService: () => WorkshopPublicationCleanupService;
    getScriptReviewReportCleanupService: () => ScriptReviewReportCleanupService;
    now?: () => number;
    sendQueueMessage?: WorkshopCleanupQueueSender;
  }>,
): Promise<void> {
  const expected = workshopCleanupQueueNames[requireDeploymentEnvironment(environment)];
  const { now, sendQueueMessage } = dependencies;
  switch (batch.queue) {
    case expected.asset_expiry:
      return handleAssetExpiryBatch(batch, dependencies.getAssetService, now, sendQueueMessage);
    case expected.asset_gc:
      return handleAssetGcBatch(batch, dependencies.getAssetService, now, sendQueueMessage);
    case expected.publication_cleanup:
      return handlePublicationCleanupBatch(
        batch, dependencies.getPublicationService, now, sendQueueMessage,
      );
    case expected.script_review_report_cleanup:
      return handleScriptReviewReportCleanupBatch(
        batch, dependencies.getScriptReviewReportCleanupService, now, sendQueueMessage,
      );
  }
  throw new Error('Workshop cleanup Queue source is invalid');
}
