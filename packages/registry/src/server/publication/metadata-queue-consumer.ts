import 'server-only';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopRegistryMaintenanceService } from './maintenance';
import {
  REGISTRY_REDRIVE_PAGE_SIZE,
  type RegistryQueueWriteResult,
  type WorkshopRegistryQueueWriter,
} from './metadata-queue';

const INFRASTRUCTURE_RETRY_SECONDS = 60;

/**
 * From this delivery on, a refused scoped refresh falls back to one full
 * refresh. It must stay well below the metadata queue's `max_retries` (32) in
 * `apps/workshop/wrangler.jsonc`, so the full path keeps most of the budget.
 */
export const REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT = 6;

const WIKI_MEMBERSHIP_REQUEST_KINDS: ReadonlySet<string> = new Set([
  'release_published',
  'package_withdrawn',
  'package_restored',
  'release_yanked',
  'release_restored',
]);

/**
 * A delivery whose body this version cannot decode. Its tag and reason name
 * the delivery's failure record; the decoder's issues are its cause.
 */
class RegistryMetadataQueueMessageRejected extends Error {
  readonly _tag = 'RegistryMetadataQueueMessageRejected';
  readonly reason = 'message_invalid';

  constructor(options?: ErrorOptions) {
    super('Registry metadata Queue message is invalid', options);
    this.name = 'RegistryMetadataQueueMessageRejected';
  }
}

/** A delivered Registry Queue message, settled by acknowledging it or redelivering it later. */
type RegistryMetadataQueueDelivery = Readonly<{
  body: unknown;
  attempts: number;
  ack: () => void;
  retry: (options: Readonly<{ delaySeconds: number }>) => void;
}>;

/** What the App binds for the Registry Queue consumer. */
export type RegistryMetadataQueueConsumerBindings = Readonly<{
  getWriter: () => WorkshopRegistryQueueWriter;
  getMaintenanceService: () => WorkshopRegistryMaintenanceService;
  refreshConsumerPages: (target?: RegistryConsumerCacheRefreshTarget) => void | Promise<void>;
  /** The failure facts of a consumer page refresh that failed. */
  projectRefreshFailure: (error: unknown) => SanitizedWorkshopError;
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
  message: RegistryMetadataQueueDelivery,
  bindings: RegistryMetadataQueueConsumerBindings,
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
        ? { errorProjection: bindings.projectRefreshFailure(error) }
        : {}
      : { errorProjection: { kind: 'RegistryPublicationFailure', ...terminal } }),
  });
}

async function redrivePending(
  writer: WorkshopRegistryQueueWriter,
  send: RegistryMetadataQueueConsumerBindings['sendQueueMessage'],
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
  message: RegistryMetadataQueueDelivery,
  bindings: RegistryMetadataQueueConsumerBindings,
): Promise<void> {
  let operation = 'consume_registry_metadata_decode';
  let requestId: string | undefined;
  const changedRequests = new Set<string>();
  let refreshAll = false;
  // Wiki startup does not feed the consumer page refresh, so it runs beside
  // the rest of the message and is awaited before the message settles.
  const wikiWork: Promise<void>[] = [];
  function startWikiWork(changedRequestId: string): void {
    wikiWork.push((async () => {
      try {
        await bindings.startWikiWork(changedRequestId);
      } catch (error) {
        // The next scheduled Wiki publication reads the current membership.
        reportFailure(message, bindings, 'consume_registry_metadata_wiki_work', error, changedRequestId,
          undefined, false);
      }
    })());
  }
  function noteResult(result: RegistryQueueWriteResult): void {
    if (result.status === 'unchanged') {
      if (result.refreshRequestId !== undefined) changedRequests.add(result.refreshRequestId);
    } else if (result.status === 'failed') {
      reportFailure(message, bindings, 'consume_registry_metadata_terminal_failure', result.cause,
        result.requestId, result.failure);
    } else if (result.kind !== 'snapshot_renewal') {
      changedRequests.add(result.requestId);
      if (WIKI_MEMBERSHIP_REQUEST_KINDS.has(result.kind)) startWikiWork(result.requestId);
    }
  }

  let failure: Readonly<{ operation: string; error: unknown }> | undefined;
  try {
    const decoded = registryMetadataQueueMessageCodec.safeDecode(message.body);
    if (!decoded.success) throw new RegistryMetadataQueueMessageRejected({ cause: decoded.error });
    const { data } = decoded.data;
    requestId = data.kind === 'request_committed' ? data.requestId : undefined;
    const writer = bindings.getWriter();
    operation = 'consume_registry_recover_snapshot';
    const recovered = await writer.recoverReadySnapshot();
    noteResult(recovered);

    switch (data.kind) {
      case 'request_committed':
        operation = 'consume_registry_publish_request';
        if (recovered.status === 'unchanged' || recovered.requestId !== data.requestId) {
          noteResult(await writer.publishRequest(data.requestId));
        }
        break;
      case 'redrive':
        operation = 'consume_registry_redrive';
        await redrivePending(writer, bindings.sendQueueMessage, data.afterRequestId);
        break;
      case 'scheduled_reconciliation':
        operation = 'consume_registry_redrive';
        await redrivePending(writer, bindings.sendQueueMessage);
        operation = 'consume_registry_metadata_maintenance';
        await bindings.getMaintenanceService().runScheduledMaintenance();
        break;
      case 'card_manifest_reconciliation':
        operation = 'consume_registry_metadata_maintenance';
        await bindings.getMaintenanceService().runCardManifestReconciliation();
        // Deployment reconciliation also refreshes consumers of an unchanged catalog.
        refreshAll = true;
        break;
    }

    operation = 'consume_registry_metadata_refresh';
    if (refreshAll) await bindings.refreshConsumerPages();
    else if (changedRequests.size > 0) {
      const target: RegistryConsumerCacheRefreshTarget = { kind: 'requests', requestIds: [...changedRequests] };
      try {
        await bindings.refreshConsumerPages(target);
      } catch (error) {
        if (message.attempts < REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT) throw error;
        // A scoped refresh still refused this late falls back to the full one,
        // so a failure only the scoped path has cannot exhaust the retries.
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'maintenance',
          subsystem: 'registry',
          operation: 'consume_registry_metadata_scoped_refresh',
          attempt: message.attempts,
          ...(requestId === undefined ? {} : { workItemId: requestId }),
          retryable: true,
          errorProjection: bindings.projectRefreshFailure(error),
        });
        await bindings.refreshConsumerPages();
      }
    }
  } catch (error) {
    failure = { operation, error };
  }

  // A Wiki start failure is reported without redelivery; only the Registry
  // and consumer refresh branch decides between acknowledgement and retry.
  // A branch rejects only when reporting its own failure threw.
  const wikiSettled = await Promise.allSettled(wikiWork);
  const unreported = wikiSettled.find(settled => settled.status === 'rejected');
  failure ??= unreported === undefined
    ? undefined
    : { operation: 'consume_registry_metadata_wiki_work', error: unreported.reason };
  if (failure === undefined) {
    message.ack();
    return;
  }
  reportFailure(message, bindings, failure.operation, failure.error, requestId);
  message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
}

/**
 * Consumes one Registry Queue batch, a message at a time. Each message first
 * recovers a snapshot an earlier delivery may have committed, then applies its
 * request, redrives pending requests or runs maintenance, and refreshes the
 * consumer pages of the requests the delivery committed or recovered. A
 * redelivery rebuilds its named request's scope; only an explicit
 * `card_manifest_reconciliation` refreshes every page. From delivery
 * `REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT` on, a refused scoped refresh falls
 * back to one full refresh. The Wiki work an applied request calls for starts
 * beside that refresh and settles before the message does. Any failure other
 * than a reported Wiki start redelivers the message after a minute.
 */
export async function consumeRegistryMetadataQueueBatch(
  messages: readonly RegistryMetadataQueueDelivery[],
  bindings: RegistryMetadataQueueConsumerBindings,
): Promise<void> {
  for (const message of messages) await consumeMessage(message, bindings);
}
