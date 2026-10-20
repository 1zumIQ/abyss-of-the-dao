import 'server-only';

import pMap from 'p-map';

import { sendWorkshopCleanupQueueMessage } from '#workshop/provider/cleanup-queues';
import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
} from '@/modules/cleanup/domain';
import type {
  WorkshopImageAssetMaintenanceOperations,
} from '@/modules/assets/server/maintenance-operations';
import type {
  WorkshopPublicationCleanupService,
} from '@/modules/publication/server';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';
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

const ASSET_MESSAGE_CONCURRENCY = 4;
const PUBLICATION_MESSAGE_CONCURRENCY = 2;
const INFRASTRUCTURE_RETRY_SECONDS = 60;
const PUBLICATION_WORK_WINDOW_MS = 2 * 60 * 1_000;
const PUBLICATION_WORKFLOW_POLL_SECONDS = 60;

type WorkshopCleanupQueueSender = typeof sendWorkshopCleanupQueueMessage;

type WorkshopCleanupConsumerDependencies = Readonly<{
  getAssetService: () => WorkshopImageAssetMaintenanceOperations;
  getPublicationService: () => WorkshopPublicationCleanupService;
  now?: () => number;
  sendQueueMessage?: WorkshopCleanupQueueSender;
}>;

function reportConsumerFailure(
  error: unknown,
  subsystem: 'assets' | 'publication',
  operation: string,
  message: WorkshopCloudflareQueueMessage,
): void {
  reportWorkshopFailure(error, {
    boundary: 'maintenance',
    subsystem,
    operation,
    attempt: message.attempts,
    retryable: true,
  });
}

/** One span per delivered message; Queue retries appear as separate attempts. */
function traceCleanup<Result>(
  name: string,
  message: WorkshopCloudflareQueueMessage,
  operation: () => Promise<Result>,
): Promise<Result> {
  return traceOperation(name, operation, { 'daoyuan.attempt': message.attempts });
}

function retryInfrastructure(message: WorkshopCloudflareQueueMessage): void {
  message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
}

async function handoffCleanupContinuation(
  topic: Parameters<WorkshopCleanupQueueSender>[0],
  message: WorkshopCloudflareQueueMessage,
  payload: unknown,
  sendQueueMessage: WorkshopCleanupQueueSender,
  delaySeconds?: number,
): Promise<void> {
  await sendQueueMessage(
    topic,
    payload,
    delaySeconds === undefined ? {} : { delaySeconds },
  );
  message.ack();
}

export async function handleAssetExpiryBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceOperations,
  now: () => number = Date.now,
  sendQueueMessage: WorkshopCleanupQueueSender = sendWorkshopCleanupQueueMessage,
): Promise<void> {
  let service: WorkshopImageAssetMaintenanceOperations | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = assetExpiryMessageCodec.decode(message.body);
      const expiryService = service ??= getService();
      const result = await traceCleanup('workshop.cleanup.asset_expiry', message, () => (
        expiryService.runExpiryCleanup(envelope.data.uploadIntentId)
      ));
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'not_due': {
          await handoffCleanupContinuation(
            'asset_expiry',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.retryAt, now()),
          );
          return;
        }
        case 'lease_held': {
          await handoffCleanupContinuation(
            'asset_expiry',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.retryAt, now()),
          );
          return;
        }
        case 'retryable': {
          message.retry({
            delaySeconds: retryWorkshopQueueUntil(result.retryAt, now()),
          });
          return;
        }
      }
    } catch (error) {
      reportConsumerFailure(error, 'assets', 'consume_asset_expiry', message);
      retryInfrastructure(message);
    }
  }, { concurrency: ASSET_MESSAGE_CONCURRENCY });
}

export async function handleAssetGcBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceOperations,
  now: () => number = Date.now,
  sendQueueMessage: WorkshopCleanupQueueSender = sendWorkshopCleanupQueueMessage,
): Promise<void> {
  let service: WorkshopImageAssetMaintenanceOperations | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = assetGcMessageCodec.decode(message.body);
      const gcService = service ??= getService();
      const result = await traceCleanup('workshop.cleanup.asset_gc', message, () => (
        gcService.runGcCleanup(envelope.data.privateObjectId)
      ));
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'not_due': {
          await handoffCleanupContinuation(
            'asset_gc',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.retryAt, now()),
          );
          return;
        }
        case 'lease_held': {
          await handoffCleanupContinuation(
            'asset_gc',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.retryAt, now()),
          );
          return;
        }
        case 'retryable': {
          message.retry({
            delaySeconds: retryWorkshopQueueUntil(result.retryAt, now()),
          });
          return;
        }
      }
    } catch (error) {
      reportConsumerFailure(error, 'assets', 'consume_asset_gc', message);
      retryInfrastructure(message);
    }
  }, { concurrency: ASSET_MESSAGE_CONCURRENCY });
}

export async function handlePublicationCleanupBatch(
  batch: WorkshopCloudflareQueueBatch,
  getService: () => WorkshopPublicationCleanupService,
  now: () => number = Date.now,
  sendQueueMessage: WorkshopCleanupQueueSender = sendWorkshopCleanupQueueMessage,
): Promise<void> {
  let service: WorkshopPublicationCleanupService | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = publicationCleanupMessageCodec.decode(message.body);
      const publicationService = service ??= getService();
      const startedAt = now();
      const result = await traceCleanup('workshop.cleanup.publication', message, () => (
        publicationService.runCleanupById(
          envelope.data.cleanupBatchId,
          { deadlineAt: startedAt + PUBLICATION_WORK_WINDOW_MS },
        )
      ));
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'continue': {
          await handoffCleanupContinuation(
            'publication_cleanup',
            message,
            envelope,
            sendQueueMessage,
          );
          return;
        }
        case 'workflow_wait': {
          await handoffCleanupContinuation(
            'publication_cleanup',
            message,
            envelope,
            sendQueueMessage,
            PUBLICATION_WORKFLOW_POLL_SECONDS,
          );
          return;
        }
        case 'not_due': {
          await handoffCleanupContinuation(
            'publication_cleanup',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.nextAttemptAt, now()),
          );
          return;
        }
        case 'retryable': {
          message.retry({
            delaySeconds: retryWorkshopQueueUntil(result.nextAttemptAt, now()),
          });
          return;
        }
        case 'lease_held': {
          await handoffCleanupContinuation(
            'publication_cleanup',
            message,
            envelope,
            sendQueueMessage,
            retryWorkshopQueueUntil(result.retryAt, now()),
          );
          return;
        }
      }
    } catch (error) {
      reportConsumerFailure(error, 'publication', 'consume_publication_cleanup', message);
      retryInfrastructure(message);
    }
  }, { concurrency: PUBLICATION_MESSAGE_CONCURRENCY });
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
  dependencies: WorkshopCleanupConsumerDependencies,
): Promise<void> {
  const deploymentEnvironment = requireDeploymentEnvironment(environment);
  const expected = workshopCleanupQueueNames[deploymentEnvironment];
  if (batch.queue === expected.asset_expiry) {
    await handleAssetExpiryBatch(
      batch,
      dependencies.getAssetService,
      dependencies.now,
      dependencies.sendQueueMessage,
    );
    return;
  }
  if (batch.queue === expected.asset_gc) {
    await handleAssetGcBatch(
      batch,
      dependencies.getAssetService,
      dependencies.now,
      dependencies.sendQueueMessage,
    );
    return;
  }
  if (batch.queue === expected.publication_cleanup) {
    await handlePublicationCleanupBatch(
      batch,
      dependencies.getPublicationService,
      dependencies.now,
      dependencies.sendQueueMessage,
    );
    return;
  }
  throw new Error('Workshop cleanup Queue source is invalid');
}
