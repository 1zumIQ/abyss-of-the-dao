import 'server-only';

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError, WorkshopFailureContext } from '@daoyuan/workshop-observability/failure/contract';
import { queueDeliveryFailure } from '@daoyuan/workshop-observability/server/queue-delivery';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopRegistryMaintenanceService } from './maintenance';
import {
  REGISTRY_REDRIVE_PAGE_SIZE,
  type RegistryQueueWriteResult,
  type WorkshopRegistryQueueWriter,
} from './metadata-queue';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

const INFRASTRUCTURE_RETRY_SECONDS = 60;

/** The metadata queue's `max_retries` in `apps/workshop/wrangler.jsonc`, whose topology test compares the two. */
export const REGISTRY_METADATA_QUEUE_MAX_RETRIES = 32;

/**
 * From this delivery on, a refused scoped refresh falls back to one full
 * refresh. It must stay well below `REGISTRY_METADATA_QUEUE_MAX_RETRIES`, so
 * the full path keeps most of the budget.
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
  id: string;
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
  error: unknown,
  operation: string,
  context: Partial<WorkshopFailureContext>,
) {
  reportWorkshopFailure(error, { boundary: 'maintenance', subsystem: 'registry', operation, ...context });
}

/** A request its writer settled as failed; no redelivery publishes it again. */
function reportSettledFailure(
  message: RegistryMetadataQueueDelivery,
  { cause, requestId, failure }: Extract<RegistryQueueWriteResult, { status: 'failed' }>,
) {
  const { reason } = projectWorkshopError(cause);
  reportFailure(cause, 'consume_registry_metadata_terminal_failure', {
    attempt: message.attempts,
    workItemId: requestId,
    terminal: true,
    retryable: failure.retryable,
    errorProjection: { kind: 'RegistryPublicationFailure', ...(reason === undefined ? {} : { reason }), ...failure },
  });
}

const redrivePending = Effect.fn('registry.publication.redrive-pending')(function* (
  writer: WorkshopRegistryQueueWriter,
  send: RegistryMetadataQueueConsumerBindings['sendQueueMessage'],
  afterRequestId?: string,
) {
  const requestIds = yield* awaitPort(writer.readPendingRequestIds(afterRequestId));
  for (const requestId of requestIds.slice(0, REGISTRY_REDRIVE_PAGE_SIZE)) {
    yield* awaitPort(send({ kind: 'request_committed', requestId }));
  }
  if (requestIds.length > REGISTRY_REDRIVE_PAGE_SIZE) {
    yield* awaitPort(send({ kind: 'redrive', afterRequestId: requestIds[REGISTRY_REDRIVE_PAGE_SIZE - 1] }));
  }
});

const consumeMessage = Effect.fn('registry.publication.consume-message')(function* (
  message: RegistryMetadataQueueDelivery,
  bindings: RegistryMetadataQueueConsumerBindings,
): Effect.fn.Return<void, unknown> {
  let operation = 'consume_registry_metadata_decode';
  let requestId: string | undefined;
  const changedRequests = new Set<string>();
  let refreshAll = false;
  // Wiki startup does not feed the consumer page refresh, so it runs beside
  // the rest of the message and is awaited before the message settles.
  const wikiWork: Fiber.Fiber<unknown, unknown>[] = [];
  const startWikiWork = (changedRequestId: string) => Effect.forkChild(
    portStep(() => bindings.startWikiWork(changedRequestId)).pipe(
      // The next scheduled Wiki publication reads the current membership.
      Effect.catch((error) => Effect.sync(() => reportFailure(error, 'consume_registry_metadata_wiki_work', {
        attempt: message.attempts, workItemId: changedRequestId, terminal: true, retryable: false,
      }))),
    ),
    { startImmediately: true },
  ).pipe(Effect.map((fiber) => { wikiWork.push(fiber); }));
  const noteResult = (result: RegistryQueueWriteResult) => Effect.suspend(() => {
    if (result.status === 'unchanged') {
      if (result.refreshRequestId !== undefined) changedRequests.add(result.refreshRequestId);
    } else if (result.status === 'failed') {
      reportSettledFailure(message, result);
    } else if (result.kind !== 'snapshot_renewal') {
      changedRequests.add(result.requestId);
      if (WIKI_MEMBERSHIP_REQUEST_KINDS.has(result.kind)) return startWikiWork(result.requestId);
    }
    return Effect.void;
  });

  const refreshScoped = (target: RegistryConsumerCacheRefreshTarget) => portStep(
    () => bindings.refreshConsumerPages(target),
  ).pipe(Effect.catch((error) => {
    if (message.attempts < REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT) return Effect.fail(error);
    // A scoped refresh still refused this late falls back to the full one,
    // so a failure only the scoped path has cannot exhaust the retries.
    reportFailure(error, 'consume_registry_metadata_scoped_refresh', {
      level: 'warning',
      attempt: message.attempts,
      workItemId: requestId ?? message.id,
      terminal: false,
      retryable: true,
      errorProjection: bindings.projectRefreshFailure(error),
    });
    return portStep(() => bindings.refreshConsumerPages());
  }));

  const consume = Effect.gen(function* () {
    const decoded = registryMetadataQueueMessageCodec.safeDecode(message.body);
    if (!decoded.success) return yield* Effect.fail(new RegistryMetadataQueueMessageRejected({ cause: decoded.error }));
    const { data } = decoded.data;
    requestId = data.kind === 'request_committed' ? data.requestId : undefined;
    const writer = bindings.getWriter();
    operation = 'consume_registry_recover_snapshot';
    const recovered = yield* awaitPort(writer.recoverReadySnapshot());
    yield* noteResult(recovered);

    switch (data.kind) {
      case 'request_committed':
        operation = 'consume_registry_publish_request';
        if (recovered.status === 'unchanged' || recovered.requestId !== data.requestId) {
          yield* noteResult(yield* awaitPort(writer.publishRequest(data.requestId)));
        }
        break;
      case 'redrive':
        operation = 'consume_registry_redrive';
        yield* redrivePending(writer, bindings.sendQueueMessage, data.afterRequestId);
        break;
      case 'scheduled_reconciliation':
        operation = 'consume_registry_redrive';
        yield* redrivePending(writer, bindings.sendQueueMessage);
        operation = 'consume_registry_metadata_maintenance';
        yield* awaitPort(bindings.getMaintenanceService().runScheduledMaintenance());
        break;
      case 'card_manifest_reconciliation':
        operation = 'consume_registry_metadata_maintenance';
        yield* awaitPort(bindings.getMaintenanceService().runCardManifestReconciliation());
        // Deployment reconciliation also refreshes consumers of an unchanged catalog.
        refreshAll = true;
        break;
    }

    operation = 'consume_registry_metadata_refresh';
    if (refreshAll) yield* awaitPort(bindings.refreshConsumerPages());
    else if (changedRequests.size > 0) {
      yield* refreshScoped({ kind: 'requests', requestIds: [...changedRequests] });
    }
  });
  // The operation a failure names is the step that was running when it failed.
  let failure: Readonly<{ operation: string; error: unknown }> | undefined = yield* consume.pipe(
    failWithRecordedDefects,
    Effect.match({
      onSuccess: () => undefined,
      onFailure: (error) => ({ operation, error }),
    }),
  );

  // A Wiki start failure is reported without redelivery; only the Registry
  // and consumer refresh branch decides between acknowledgement and retry.
  // A branch rejects only when reporting its own failure threw.
  const wikiSettled = yield* Fiber.awaitAll(wikiWork);
  const unreported = wikiSettled.find((settled) => Exit.isFailure(settled));
  failure ??= unreported === undefined || !Exit.isFailure(unreported)
    ? undefined
    : { operation: 'consume_registry_metadata_wiki_work', error: Cause.squash(unreported.cause) };
  if (failure === undefined) {
    message.ack();
    return;
  }
  reportFailure(failure.error, failure.operation, {
    ...queueDeliveryFailure(failure.error, {
      messageId: message.id,
      attempts: message.attempts,
      maxRetries: REGISTRY_METADATA_QUEUE_MAX_RETRIES,
      workItemId: requestId,
    }),
    ...(failure.operation === 'consume_registry_metadata_refresh'
      ? { errorProjection: bindings.projectRefreshFailure(failure.error) }
      : {}),
  });
  message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
});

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
 * than a reported Wiki start redelivers the message after a minute; its first
 * and its last delivery are reported as errors, those between as warnings.
 */
export function consumeRegistryMetadataQueueBatch(
  messages: readonly RegistryMetadataQueueDelivery[],
  bindings: RegistryMetadataQueueConsumerBindings,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    for (const message of messages) yield* consumeMessage(message, bindings);
  }));
}
