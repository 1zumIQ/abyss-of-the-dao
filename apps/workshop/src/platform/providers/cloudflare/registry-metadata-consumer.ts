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
import {
  RegistryMetadataQueueBlockedError,
  type RegistryMetadataQueueBlockedResult,
  type RegistryMetadataQueueDrainResult,
  type WorkshopRegistryMetadataQueueDrainer,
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

/** Applied requests that change source availability, and with it Wiki membership. */
const WIKI_MEMBERSHIP_REQUEST_KINDS: ReadonlySet<string> = new Set([
  'package_withdrawn',
  'package_restored',
  'release_yanked',
  'release_restored',
]);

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
  /**
   * Starts the Wiki work an applied request calls for once it changed which
   * releases are available: one publication run, which derives membership
   * from PostgreSQL so removal needs nothing else, and the automatic
   * generation run that falls back after a yank or follows a restoration.
   */
  startWikiWork: (requestId: string) => Promise<unknown>;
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

function retryBlockedQueue(
  message: WorkshopCloudflareQueueMessage,
  blocked: RegistryMetadataQueueBlockedResult,
  operation: RegistryMetadataConsumerOperation,
  now: number,
): void {
  if (blocked.leaseExpiresAt === null) {
    message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
    return;
  }
  if (
    blocked.reason === 'release_workflow'
    && Date.parse(blocked.leaseExpiresAt) <= now
  ) {
    // Only Workflow recovery releases a stalled release head; polling its
    // expired lease would spend the message's Queue retries within seconds.
    reportConsumerFailure(
      new RegistryMetadataQueueBlockedError(blocked),
      operation,
      message,
      blocked.requestId,
    );
    message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
    return;
  }
  message.retry({
    delaySeconds: retryWorkshopQueueUntil(blocked.leaseExpiresAt, now),
  });
}

function maintenanceQueueBlockage(
  error: unknown,
): RegistryMetadataQueueBlockedResult | null {
  return error instanceof Error
    && error.cause instanceof RegistryMetadataQueueBlockedError
    ? error.cause.blocked
    : null;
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
  // Queue messages only wake the strict FIFO drainer; no message kind records
  // which request an earlier delivery committed. A redelivery therefore cannot
  // prove that the earlier refresh succeeded or reconstruct its narrow scope.
  if (message.attempts > 1) return undefined;
  const requestIds = new Set<string>();
  // A release recovery can settle the named request outside this drainer. Keep
  // its invalidation even when this delivery drains another request afterward.
  if (envelope.data.kind === 'request_committed') {
    requestIds.add(envelope.data.requestId);
  }
  if (drainedRequestId !== undefined) {
    requestIds.add(drainedRequestId);
  }
  return requestIds.size > 0
    ? { kind: 'requests', requestIds: [...requestIds] }
    : undefined;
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
      retryBlockedQueue(
        message,
        result,
        'consume_registry_metadata_drain',
        dependencies.now?.() ?? Date.now(),
      );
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
      try {
        if (WIKI_MEMBERSHIP_REQUEST_KINDS.has(result.kind)) await dependencies.startWikiWork(result.requestId);
      } catch (error) {
        // The request is applied; the scheduled publish run reconciles a failed start.
        reportConsumerFailure(error, 'consume_registry_metadata_wiki_work', message, result.requestId, false);
      }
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
    await refreshConsumerPages(
      dependencies,
      envelope.data.kind === 'scheduled_reconciliation'
        && message.attempts === 1
        && execution.initialDrain.requestIds.length > 0
        ? { kind: 'requests', requestIds: [...execution.initialDrain.requestIds] }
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
    const blocked = maintenanceQueueBlockage(cause);
    if (blocked !== null) {
      retryBlockedQueue(
        message,
        blocked,
        operation,
        dependencies.now?.() ?? Date.now(),
      );
      return;
    }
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
