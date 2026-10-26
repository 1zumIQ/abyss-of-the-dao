import 'server-only';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
  type RegistryMetadataQueueMessageV1,
} from '@daoyuan/registry/domain';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type {
  WorkshopRegistryMaintenanceService,
} from '@daoyuan/registry/server/publication/maintenance';
import type {
  RegistryMetadataQueueDrainResult,
  WorkshopRegistryMetadataQueueDrainer,
} from '@daoyuan/registry/server/publication/metadata-queue';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type {
  WorkshopCloudflareQueueBatch,
  WorkshopCloudflareQueueMessage,
} from './queue-consumer';
import { retryWorkshopQueueUntil } from './queue-consumer';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';
import {
  projectWorkshopCloudflareMaintenanceRequestFailure,
} from './maintenance-request';

const INFRASTRUCTURE_RETRY_SECONDS = 60;

type RegistryMetadataConsumerOperation =
  | 'consume_registry_metadata_decode'
  | 'consume_registry_metadata_drain'
  | 'consume_registry_metadata_handoff'
  | 'consume_registry_metadata_maintenance'
  | 'consume_registry_metadata_refresh';

class RegistryMetadataConsumerOperationError extends Error {
  constructor(
    readonly operation: RegistryMetadataConsumerOperation,
    readonly cause: unknown,
  ) {
    super('Workshop Registry metadata consumer operation failed', { cause });
    this.name = 'RegistryMetadataConsumerOperationError';
  }
}

async function runConsumerOperation<Result>(
  operation: RegistryMetadataConsumerOperation,
  execute: () => Promise<Result>,
): Promise<Result> {
  try {
    return await runFailurePhase(operation, execute);
  } catch (error) {
    throw new RegistryMetadataConsumerOperationError(operation, error);
  }
}

type RegistryMetadataQueueSender = (
  data: RegistryMetadataQueueMessageDataV1,
  options?: Readonly<{ delaySeconds?: number }>,
) => Promise<void>;

type RegistryMetadataConsumerDependencies = Readonly<{
  getDrainer: () => WorkshopRegistryMetadataQueueDrainer;
  getMaintenanceService: () => WorkshopRegistryMaintenanceService;
  refreshConsumerPages: (target?: RegistryConsumerCacheRefreshTarget) => void | Promise<void>;
  sendQueueMessage: RegistryMetadataQueueSender;
  now?: () => number;
}>;

function reportConsumerFailure(
  error: unknown,
  operation: string,
  message: WorkshopCloudflareQueueMessage,
  workItemId?: string,
  retryable = true,
  errorProjection?: SanitizedWorkshopError,
): void {
  reportWorkshopFailure(error, {
    boundary: 'maintenance',
    subsystem: 'registry',
    operation,
    attempt: message.attempts,
    ...(workItemId === undefined ? {} : { workItemId }),
    retryable,
    ...(errorProjection === undefined ? {} : { errorProjection }),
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
  await runConsumerOperation(
    'consume_registry_metadata_handoff',
    () => sendQueueMessage(data),
  );
  message.ack();
}

async function refreshConsumerPages(
  dependencies: RegistryMetadataConsumerDependencies,
  target?: RegistryConsumerCacheRefreshTarget,
): Promise<void> {
  await runConsumerOperation(
    'consume_registry_metadata_refresh',
    async () => dependencies.refreshConsumerPages(target),
  );
}

function drainRefreshTarget(
  message: WorkshopCloudflareQueueMessage,
  envelope: RegistryMetadataQueueMessageV1,
  drainedRequestId?: string,
): RegistryConsumerCacheRefreshTarget | undefined {
  // A continuation has no durable identity for a previous attempt's committed
  // request. A later drain cannot prove that earlier refresh succeeded.
  if (message.attempts > 1 && envelope.data.kind === 'continuation') return undefined;
  const requestIds = drainedRequestId === undefined ? [] : [drainedRequestId];
  if (
    envelope.data.kind === 'request_committed'
    && (message.attempts > 1 || drainedRequestId === undefined)
  ) requestIds.push(envelope.data.requestId);
  return requestIds.length === 0
    ? undefined
    : { kind: 'requests', requestIds: [...new Set(requestIds)] };
}

async function handleDrainResult(
  message: WorkshopCloudflareQueueMessage,
  envelope: RegistryMetadataQueueMessageV1,
  result: RegistryMetadataQueueDrainResult,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<void> {
  switch (result.status) {
    case 'empty':
      await refreshConsumerPages(dependencies, drainRefreshTarget(message, envelope));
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
        new Error('Workshop Registry metadata reconciliation is required', { cause: result.cause }),
        'consume_registry_metadata_reconciliation',
        message,
        result.requestId,
        true,
        { kind: 'RegistryMetadataPublicationFailure', ...result.failure },
      );
      message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
      return;
    case 'failed':
      reportConsumerFailure(
        new Error('Workshop Registry metadata request failed', { cause: result.cause }),
        'consume_registry_metadata_terminal_failure',
        message,
        result.requestId,
        result.failure.retryable,
        { kind: 'RegistryMetadataPublicationFailure', ...result.failure },
      );
      await refreshConsumerPages(dependencies);
      message.ack();
      return;
    case 'succeeded':
      await refreshConsumerPages(dependencies, drainRefreshTarget(message, envelope, result.requestId));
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
  const execution = await runConsumerOperation(
    'consume_registry_metadata_maintenance',
    () => {
      const service = dependencies.getMaintenanceService();
      return envelope.data.kind === 'card_manifest_reconciliation'
        ? service.runCardManifestReconciliation()
        : service.runScheduledMaintenance();
    },
  );
  // A redelivery can observe no work after the previous attempt committed
  // content but failed before refreshing (or even returning its drain summary).
  // Explicit deployment/smoke reconciliation remains an invalidation trigger.
  if (
    envelope.data.kind === 'card_manifest_reconciliation'
    || execution.initialDrain.hasContentChanges
    || message.attempts > 1
  ) {
    const requestIds = [...new Set([
      ...execution.initialDrain.requestIds,
      ...(execution.action.kind === 'card_manifests_changed' ? [execution.action.requestId] : []),
    ])];
    await refreshConsumerPages(
      dependencies,
      envelope.data.kind === 'scheduled_reconciliation'
        && message.attempts === 1
        && requestIds.length > 0
        ? { kind: 'requests', requestIds }
        : undefined,
    );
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
  let workItemId: string | undefined;
  try {
    const envelope = registryMetadataQueueMessageCodec.decode(message.body);
    workItemId = envelope.data.kind === 'request_committed'
      ? envelope.data.requestId
      : undefined;
    if (
      envelope.data.kind === 'card_manifest_reconciliation'
      || envelope.data.kind === 'scheduled_reconciliation'
    ) {
      await handleMaintenanceMessage(message, envelope, dependencies);
      return;
    }
    const drainResult = await runConsumerOperation(
      'consume_registry_metadata_drain',
      () => dependencies.getDrainer().drainNextMetadataRequest(),
    );
    await handleDrainResult(
      message,
      envelope,
      drainResult,
      dependencies,
    );
  } catch (error) {
    const operationError = error instanceof RegistryMetadataConsumerOperationError
      ? error
      : null;
    const cause = operationError?.cause ?? error;
    const operation = operationError?.operation
      ?? 'consume_registry_metadata_decode';
    reportConsumerFailure(
      cause,
      operation,
      message,
      workItemId,
      true,
      operation === 'consume_registry_metadata_refresh'
        ? projectWorkshopCloudflareMaintenanceRequestFailure(cause)
        : undefined,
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
