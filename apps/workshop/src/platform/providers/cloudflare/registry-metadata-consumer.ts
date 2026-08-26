import 'server-only';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
  type RegistryMetadataQueueMessageV1,
} from '@/modules/registry/domain';
import type {
  WorkshopRegistryMaintenanceService,
} from '@/modules/registry/server/publication/maintenance';
import type {
  RegistryMetadataQueueDrainResult,
  WorkshopRegistryMetadataQueueDrainer,
} from '@/modules/registry/server/publication/metadata-queue';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import type {
  WorkshopCloudflareQueueBatch,
  WorkshopCloudflareQueueMessage,
} from './queue-consumer';
import { retryWorkshopQueueUntil } from './queue-consumer';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';

const INFRASTRUCTURE_RETRY_SECONDS = 60;

type RegistryMetadataQueueSender = (
  data: RegistryMetadataQueueMessageDataV1,
  options?: Readonly<{ delaySeconds?: number }>,
) => Promise<void>;

type RegistryMetadataConsumerDependencies = Readonly<{
  getDrainer: () => WorkshopRegistryMetadataQueueDrainer;
  getMaintenanceService: () => WorkshopRegistryMaintenanceService;
  refreshConsumerPages: () => void | Promise<void>;
  sendQueueMessage: RegistryMetadataQueueSender;
  now?: () => number;
}>;

function reportConsumerFailure(
  error: unknown,
  operation: string,
  requestId?: string,
  retryable = true,
): void {
  reportWorkshopFailure(error, {
    boundary: 'maintenance',
    subsystem: 'registry',
    operation,
    ...(requestId === undefined ? {} : { requestId }),
    retryable,
  });
}

function blockedRetrySeconds(
  result: Extract<RegistryMetadataQueueDrainResult, { status: 'blocked' }>,
  now: number,
): number {
  return result.leaseExpiresAt === null
    ? INFRASTRUCTURE_RETRY_SECONDS
    : retryWorkshopQueueUntil(result.leaseExpiresAt, now);
}

async function handoffContinuation(
  message: WorkshopCloudflareQueueMessage,
  data: RegistryMetadataQueueMessageDataV1,
  sendQueueMessage: RegistryMetadataQueueSender,
): Promise<void> {
  await sendQueueMessage(data);
  message.ack();
}

async function handleDrainResult(
  message: WorkshopCloudflareQueueMessage,
  result: RegistryMetadataQueueDrainResult,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<void> {
  switch (result.status) {
    case 'empty':
      message.ack();
      return;
    case 'blocked':
      message.retry({
        delaySeconds: blockedRetrySeconds(
          result,
          dependencies.now?.() ?? Date.now(),
        ),
      });
      return;
    case 'reconciliation_required':
      reportConsumerFailure(
        new Error('Workshop Registry metadata reconciliation is required'),
        'consume_registry_metadata_reconciliation',
        result.requestId,
      );
      message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
      return;
    case 'failed':
      reportConsumerFailure(
        new Error('Workshop Registry metadata request failed'),
        'consume_registry_metadata_terminal_failure',
        result.requestId,
        result.failure.retryable,
      );
      message.ack();
      return;
    case 'succeeded':
      if (result.changed) await dependencies.refreshConsumerPages();
      if (result.hasMore) {
        await handoffContinuation(
          message,
          { kind: 'continuation' },
          dependencies.sendQueueMessage,
        );
        return;
      }
      message.ack();
  }
}

async function handleMaintenanceMessage(
  message: WorkshopCloudflareQueueMessage,
  envelope: RegistryMetadataQueueMessageV1,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<void> {
  const service = dependencies.getMaintenanceService();
  const execution = envelope.data.kind === 'card_manifest_reconciliation'
    ? await service.runCardManifestReconciliation()
    : await service.runScheduledMaintenance();
  if (
    execution.initialDrain.succeededCount > 0
    || execution.action.kind !== 'none'
  ) {
    await dependencies.refreshConsumerPages();
  }
  if (execution.initialDrain.hasMore) {
    await handoffContinuation(
      message,
      envelope.data,
      dependencies.sendQueueMessage,
    );
    return;
  }
  message.ack();
}

async function consumeMessage(
  message: WorkshopCloudflareQueueMessage,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<void> {
  let requestId: string | undefined;
  try {
    const envelope = registryMetadataQueueMessageCodec.decode(message.body);
    requestId = envelope.data.kind === 'request_committed'
      ? envelope.data.requestId
      : undefined;
    if (
      envelope.data.kind === 'card_manifest_reconciliation'
      || envelope.data.kind === 'scheduled_reconciliation'
    ) {
      await handleMaintenanceMessage(message, envelope, dependencies);
      return;
    }
    await handleDrainResult(
      message,
      await dependencies.getDrainer().drainNextMetadataRequest(),
      dependencies,
    );
  } catch (error) {
    reportConsumerFailure(
      error,
      'consume_registry_metadata',
      requestId,
    );
    message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
  }
}

export async function routeWorkshopRegistryMetadataQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<boolean> {
  const deploymentEnvironment = environment.DAOYUAN_ENVIRONMENT;
  if (
    deploymentEnvironment !== 'preview'
    && deploymentEnvironment !== 'production'
  ) {
    throw new Error('Workshop Registry metadata Queue environment is invalid');
  }
  if (batch.queue !== workshopRegistryMetadataQueueNames[deploymentEnvironment]) {
    return false;
  }
  for (const message of batch.messages) {
    await consumeMessage(message, dependencies);
  }
  return true;
}
