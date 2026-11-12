import 'server-only';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type { WorkshopRegistryMaintenanceService } from '@daoyuan/registry/server/publication/maintenance';
import {
  REGISTRY_REDRIVE_PAGE_SIZE,
  type RegistryQueueWriteResult,
  type WorkshopRegistryQueueWriter,
} from '@daoyuan/registry/server/publication/metadata-queue';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopCloudflareQueueBatch, WorkshopCloudflareQueueMessage } from './queue-consumer';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';
import { projectWorkshopCloudflareMaintenanceRequestFailure } from './maintenance-request';

const INFRASTRUCTURE_RETRY_SECONDS = 60;

const WIKI_MEMBERSHIP_REQUEST_KINDS: ReadonlySet<string> = new Set([
  'release_published',
  'package_withdrawn',
  'package_restored',
  'release_yanked',
  'release_restored',
]);

type RegistryMetadataConsumerDependencies = Readonly<{
  getWriter: () => WorkshopRegistryQueueWriter;
  getMaintenanceService: () => WorkshopRegistryMaintenanceService;
  refreshConsumerPages: (target?: RegistryConsumerCacheRefreshTarget) => void | Promise<void>;
  sendQueueMessage: (data: RegistryMetadataQueueMessageDataV1) => Promise<void>;
  /**
   * Starts the Wiki work an applied request calls for once it changed which
   * releases are available: one publication run, which derives membership
   * from PostgreSQL so removal needs nothing else, and the automatic
   * generation run that writes a new release's entries, falls back after a
   * yank or follows a restoration.
   */
  startWikiWork: (requestId: string) => Promise<unknown>;
}>;

function reportFailure(
  message: WorkshopCloudflareQueueMessage,
  operation: string,
  error: unknown,
  workItemId?: string,
  terminal?: Extract<RegistryQueueWriteResult, { status: 'failed' }>['failure'],
  retryable = terminal === undefined,
) {
  reportWorkshopFailure(error, {
    boundary: 'maintenance',
    subsystem: 'registry',
    operation,
    attempt: message.attempts,
    ...(workItemId === undefined ? {} : { workItemId }),
    retryable,
    ...(terminal === undefined
      ? operation === 'consume_registry_metadata_refresh'
        ? { errorProjection: projectWorkshopCloudflareMaintenanceRequestFailure(error) }
        : {}
      : { errorProjection: { kind: 'RegistryPublicationFailure', ...terminal } }),
  });
}

async function redrivePending(
  writer: WorkshopRegistryQueueWriter,
  send: RegistryMetadataConsumerDependencies['sendQueueMessage'],
  afterRequestId?: string,
) {
  const requestIds = await writer.readPendingRequestIds(afterRequestId);
  for (const requestId of requestIds.slice(0, REGISTRY_REDRIVE_PAGE_SIZE)) {
    await send({ kind: 'request_committed', requestId });
  }
  if (requestIds.length > REGISTRY_REDRIVE_PAGE_SIZE) {
    await send({ kind: 'redrive', afterRequestId: requestIds[REGISTRY_REDRIVE_PAGE_SIZE - 1] });
  }
}

async function consumeMessage(
  message: WorkshopCloudflareQueueMessage,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<void> {
  let operation = 'consume_registry_metadata_decode';
  let requestId: string | undefined;
  const changedRequests = new Set<string>();
  let refreshAll = message.attempts > 1;
  async function noteResult(result: RegistryQueueWriteResult): Promise<void> {
    if (result.status === 'unchanged') {
      if (result.refreshRequestId !== undefined) changedRequests.add(result.refreshRequestId);
    } else if (result.status === 'failed') {
      reportFailure(message, 'consume_registry_metadata_terminal_failure', result.cause,
        result.requestId, result.failure);
    } else if (result.kind !== 'snapshot_renewal') {
      changedRequests.add(result.requestId);
      if (WIKI_MEMBERSHIP_REQUEST_KINDS.has(result.kind)) {
        try {
          await dependencies.startWikiWork(result.requestId);
        } catch (error) {
          // The next scheduled Wiki publication reads the current membership.
          reportFailure(message, 'consume_registry_metadata_wiki_work', error, result.requestId, undefined, false);
        }
      }
    }
  }

  try {
    const { data } = registryMetadataQueueMessageCodec.decode(message.body);
    requestId = data.kind === 'request_committed' ? data.requestId : undefined;
    const writer = dependencies.getWriter();
    operation = 'consume_registry_recover_snapshot';
    const recovered = await writer.recoverReadySnapshot();
    await noteResult(recovered);

    switch (data.kind) {
      case 'request_committed':
        operation = 'consume_registry_publish_request';
        if (recovered.status === 'unchanged' || recovered.requestId !== data.requestId) {
          await noteResult(await writer.publishRequest(data.requestId));
        }
        break;
      case 'redrive':
        operation = 'consume_registry_redrive';
        await redrivePending(writer, dependencies.sendQueueMessage, data.afterRequestId);
        break;
      case 'scheduled_reconciliation':
        operation = 'consume_registry_redrive';
        await redrivePending(writer, dependencies.sendQueueMessage);
        operation = 'consume_registry_metadata_maintenance';
        await dependencies.getMaintenanceService().runScheduledMaintenance();
        break;
      case 'card_manifest_reconciliation':
        operation = 'consume_registry_metadata_maintenance';
        await dependencies.getMaintenanceService().runCardManifestReconciliation();
        // Deployment reconciliation also refreshes consumers of an unchanged catalog.
        refreshAll = true;
        break;
    }

    operation = 'consume_registry_metadata_refresh';
    if (refreshAll) await dependencies.refreshConsumerPages();
    else if (changedRequests.size > 0) {
      await dependencies.refreshConsumerPages({ kind: 'requests', requestIds: [...changedRequests] });
    }
    message.ack();
  } catch (error) {
    reportFailure(message, operation, error, requestId);
    message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
  }
}

export async function routeWorkshopRegistryMetadataQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  dependencies: RegistryMetadataConsumerDependencies,
): Promise<boolean> {
  const deploymentEnvironment = environment.DAOYUAN_ENVIRONMENT;
  if (deploymentEnvironment !== 'preview' && deploymentEnvironment !== 'production') {
    throw new Error('Workshop Registry Queue environment is invalid');
  }
  if (batch.queue !== workshopRegistryMetadataQueueNames[deploymentEnvironment]) return false;
  for (const message of batch.messages) await consumeMessage(message, dependencies);
  return true;
}
