import * as Effect from 'effect/Effect';
import handler from 'vinext/server/fetch-handler';
import { cacheForRequest } from 'vinext/cache';
import { bindMarkdownRenderSlot } from '@daoyuan/domain/readme-preview/render';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { InvocationMarker } from '@daoyuan/monitoring/invocation';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';

import { createWorkshopScheduledPass } from '@/app/workshop/api/internal/maintenance/_lib/scheduled-pass';
import { MAINTENANCE_CRON, RECONCILIATION_CRON } from '@/platform/providers/cloudflare/cron-topology';
import {
  loadWorkshopImageAssetMaintenanceOperations,
} from '@/app/workshop/api/assets/_lib/maintenance-operations';
import {
  getWorkshopPublicationCleanupService,
} from '@/platform/publication/cleanup-runtime';
import { getWorkshopScriptReviewReportCleanup } from '@/platform/script-review/report-cleanup';
import { runObservedWorkshopRequest } from '@/platform/providers/cloudflare/observability-server';
import { workshopAgent, workshopWorkerHandler, workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
import {
  WorkshopScriptReviewAgent as ScriptReviewAgentClass,
} from '@/platform/providers/cloudflare/script-review-agent';
import {
  WorkshopWikiSummaryAgent as WikiSummaryAgentClass,
} from '@/platform/providers/cloudflare/wiki-summary-agent';
import { workshopCleanupQueueNames } from '@/platform/providers/cloudflare/cleanup-queue-topology';
import { WORKSHOP_CLEANUP_TOPIC_OWNERS } from '@daoyuan/database/workshop/cleanup-outbox/messages';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  startWikiWorkAfterSourceEvent,
} from '@/platform/providers/cloudflare/wiki-generation';
import {
  routeWorkshopCleanupQueueBatch,
} from '@/platform/providers/cloudflare/cleanup-consumers';
import {
  routeWorkshopRegistryMetadataQueueBatch,
} from '@/platform/providers/cloudflare/registry-metadata-consumer';
import {
  publishWorkshopRegistryMetadataQueueMessage,
} from '@/platform/registry/metadata-queue-publisher';
import {
  getWorkshopPublicationRegistryRuntime,
} from '@/platform/publication/registry-publication-runtime';
import { checkWorkshopRegionalIngress } from '@/platform/providers/cloudflare/regional-ingress';
import { checkArtifactIngress } from '@/platform/providers/cloudflare/artifact-ingress';
import {
  WorkshopResponseStoreRetentionWorkflow,
} from '@/platform/providers/cloudflare/workflows/response-store-retention';

export {
  WorkshopReleasePublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/publication';
export {
  WorkshopPublicationStepEntrypoint,
} from '@/platform/providers/cloudflare/workflows/publication-steps';
export {
  WorkshopValidationWorkflow,
} from '@/platform/providers/cloudflare/workflows/validation';
export {
  WorkshopScriptReviewOutbound,
} from '@/platform/providers/cloudflare/agent-sandbox';
export {
  WorkshopScriptReviewSandbox,
} from '@/platform/providers/cloudflare/script-review-sandbox';
export {
  WorkshopScriptReviewSettings,
} from '@/platform/providers/cloudflare/script-review-settings';
export {
  WorkshopScriptReviewWorkflow,
} from '@/platform/providers/cloudflare/workflows/script-review';
export {
  WikiPublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/wiki-publication';
export {
  WorkshopWikiAgentSettings,
} from '@/platform/providers/cloudflare/wiki-agent-settings';

/**
 * The Agents. The Agents SDK reads their own prototypes and routes by their
 * class names, so the wrapper leaves both alone and observes construction and
 * the alarm, which runs each Agent's queued jobs.
 */
export const WorkshopScriptReviewAgent = workshopAgent(ScriptReviewAgentClass, {
  alarmOperation: 'script_review_agent_alarm',
  subsystem: 'script_review',
});
export type WorkshopScriptReviewAgent = ScriptReviewAgentClass;
export const WorkshopWikiSummaryAgent = workshopAgent(WikiSummaryAgentClass, {
  alarmOperation: 'wiki_summary_agent_alarm',
  subsystem: 'publication',
});
export type WorkshopWikiSummaryAgent = WikiSummaryAgentClass;
export {
  WorkshopWikiGenerationWorkflow,
} from '@/platform/providers/cloudflare/workflows/wiki-generation';

bindMarkdownRenderSlot(cacheForRequest(() => ({})));

const runScheduledPass = createWorkshopScheduledPass();

type WorkshopQueueHandler = NonNullable<ExportedHandler<CloudflareEnv>['queue']>;

const consumeQueueBatch = Effect.fn('workshop.worker.consume-queue-batch')(function* (
  ...[batch, workerEnv, context]: Parameters<WorkshopQueueHandler>
): Effect.fn.Return<void, unknown> {
  const handled = yield* portStep(() => routeWorkshopRegistryMetadataQueueBatch(
    batch,
    workerEnv,
    {
      getWriter: () => (
        getWorkshopPublicationRegistryRuntime().queueWriter
      ),
      getMaintenanceService: () => (
        getWorkshopPublicationRegistryRuntime().maintenanceService
      ),
      refreshConsumerPages: (target) => refreshWorkshopConsumerPages(
        request => context.exports.default.fetch(request),
        workerEnv,
        target,
      ),
      sendQueueMessage: publishWorkshopRegistryMetadataQueueMessage,
      startWikiWork: (requestId) => startWikiWorkAfterSourceEvent({ kind: 'availability_changed', requestId }),
    },
  ));
  if (handled) return;
  yield* portStep(() => routeWorkshopCleanupQueueBatch(batch, workerEnv, {
    getAssetService: loadWorkshopImageAssetMaintenanceOperations,
    getPublicationService: getWorkshopPublicationCleanupService,
    getScriptReviewReportCleanupService: getWorkshopScriptReviewReportCleanup,
  }));
});

const workshopCloudflareHandler = {
  fetch(request, workerEnv, context) {
    return runPromise(Effect.gen(function* () {
      const regionalResponse = checkWorkshopRegionalIngress(request);
      if (regionalResponse) return regionalResponse;
      const ingressResponse = yield* portStep(() => checkArtifactIngress(request, workerEnv));
      if (ingressResponse) return ingressResponse;
      // Request-error reports state the response progress and downstream cancellation.
      return yield* portStep(() => runObservedWorkshopRequest(
        request,
        () => runPromise(portStep(() => handler.fetch(request, workerEnv, context))),
      ));
    }));
  },

  scheduled: (controller, workerEnv, _context) => runScheduledPass(controller, workerEnv),

  queue: (batch, workerEnv, context) => runPromise(consumeQueueBatch(batch, workerEnv, context)),
} satisfies ExportedHandler<CloudflareEnv>;

const cleanupQueueOwners = new Map<string, WorkshopFailureSubsystem>(Object.values(workshopCleanupQueueNames).flatMap((names) => (
  Object.entries(names).map(([topic, queue]) => [
    queue,
    WORKSHOP_CLEANUP_TOPIC_OWNERS[topic as keyof typeof WORKSHOP_CLEANUP_TOPIC_OWNERS],
  ] as const)
)));
const registryMetadataQueues = new Set<string>(Object.values(workshopRegistryMetadataQueueNames));

/** The owner of a failure no Cron pass or Queue consumer reported itself. */
function entryFailureSubsystem(marker: InvocationMarker): WorkshopFailureSubsystem {
  if (marker.trigger === 'scheduled') return marker.operation === 'reconcile_workflows' ? 'publication' : 'registry';
  if (registryMetadataQueues.has(marker.operation)) return 'registry';
  // A queue this Worker does not consume is a deployment fault.
  return cleanupQueueOwners.get(marker.operation) ?? 'monitoring';
}

/**
 * A request is listed as in flight in its isolate, without a start record:
 * Workers Logs already records its URL. Cron passes and Queue batches
 * announce theirs and report what they throw.
 */
export default workshopWorkerHandler(workshopCloudflareHandler, {
  subsystem: entryFailureSubsystem,
  boundary: (marker) => (marker.trigger === 'queue' ? 'maintenance' : 'scheduled'),
  scheduled: ({ cron }) => ({
    operation: cron === RECONCILIATION_CRON.preview || cron === RECONCILIATION_CRON.production ? 'reconcile_workflows'
      : cron === MAINTENANCE_CRON ? 'scheduled_maintenance' : 'unknown_scheduled_trigger',
  }),
});

export const ResponseStoreRetentionWorkflow = workshopWorkflow(WorkshopResponseStoreRetentionWorkflow, {
  operation: 'retire_response_store',
  subsystem: 'assets',
});
