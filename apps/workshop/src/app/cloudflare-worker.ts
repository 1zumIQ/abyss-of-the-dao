import handler from 'vinext/server/fetch-handler';
import * as Data from 'effect/Data';
import type { InvocationMarker } from '@daoyuan/monitoring/invocation';
import type { WorkshopFailureSubsystem } from '@daoyuan/workshop-observability/failure/contract';

import {
  runWorkshopScheduledMaintenance,
} from '@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance';
import {
  loadWorkshopImageAssetMaintenanceOperations,
} from '@/app/workshop/api/assets/_lib/maintenance-operations';
import {
  getWorkshopPublicationCleanupService,
} from '@/platform/publication/cleanup-runtime';
import { getWorkshopScriptReviewReportCleanup } from '@/platform/script-review/report-cleanup';
import { runObservedWorkshopRequest } from '@/platform/providers/cloudflare/observability-server';
import { workshopAgent, workshopWorkerHandler } from '@/platform/providers/cloudflare/observed-entry';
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
  reconcileWorkshopWorkflows,
} from '@/platform/providers/cloudflare/workflow-reconciliation';
import {
  startScheduledWikiPublication,
} from '@/platform/providers/cloudflare/wiki-publication';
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

/**
 * A scheduled pass starts no step after this budget and stops waiting for a
 * Workflows status read at it; the next pass picks up the rest. A step already
 * started finishes. The database client bounds a started database operation,
 * so a pass ends before the next ten-minute pass and inside the 15-minute Cron
 * limit unless a started Workflows, Agent or Queue call itself hangs.
 */
const SCHEDULED_PASS_BUDGET_MS = 5 * 60 * 1_000;

const RECONCILIATION_CRON = '*/10 * * * *';
const MAINTENANCE_CRON = '10 */2 * * *';

/** A Cron trigger the deployment configures and this Worker has no pass for. */
class WorkshopScheduledTriggerUnknown extends Data.TaggedError('WorkshopScheduledTriggerUnknown')<{
  readonly reason: 'cron_not_configured';
  readonly cron: string;
}> {}

async function runScheduledPass(controller: ScheduledController, workerEnv: CloudflareEnv): Promise<void> {
  const budget = AbortSignal.timeout(SCHEDULED_PASS_BUDGET_MS);
  if (controller.cron === RECONCILIATION_CRON) {
    await reconcileWorkshopWorkflows(workerEnv, budget);
    return;
  }
  if (controller.cron !== MAINTENANCE_CRON) {
    throw new WorkshopScheduledTriggerUnknown({ reason: 'cron_not_configured', cron: controller.cron });
  }
  await runWorkshopScheduledMaintenance(
    controller.scheduledTime,
    workerEnv.DAOYUAN_ENVIRONMENT,
    {
      sendRegistryReconciliation: () => (
        publishWorkshopRegistryMetadataQueueMessage({
          kind: 'scheduled_reconciliation',
        })
      ),
    },
    budget,
  );
  await startScheduledWikiPublication(workerEnv, budget);
}

type WorkshopQueueHandler = NonNullable<ExportedHandler<CloudflareEnv>['queue']>;

async function consumeQueueBatch(...[batch, workerEnv, context]: Parameters<WorkshopQueueHandler>): Promise<void> {
  const handled = await routeWorkshopRegistryMetadataQueueBatch(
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
  );
  if (handled) return;
  await routeWorkshopCleanupQueueBatch(batch, workerEnv, {
    getAssetService: loadWorkshopImageAssetMaintenanceOperations,
    getPublicationService: getWorkshopPublicationCleanupService,
    getScriptReviewReportCleanupService: getWorkshopScriptReviewReportCleanup,
  });
}

const workshopCloudflareHandler = {
  async fetch(request, workerEnv, context) {
    const regionalResponse = checkWorkshopRegionalIngress(request);
    if (regionalResponse) return regionalResponse;
    const ingressResponse = await checkArtifactIngress(request, workerEnv);
    if (ingressResponse) return ingressResponse;
    // Request-error reports state the response progress and downstream cancellation.
    return runObservedWorkshopRequest(
      request,
      async () => handler.fetch(request, workerEnv, context),
    );
  },

  scheduled: (controller, workerEnv, _context) => runScheduledPass(controller, workerEnv),

  queue: (batch, workerEnv, context) => consumeQueueBatch(batch, workerEnv, context),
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
  scheduled: (controller) => ({
    operation: controller.cron === RECONCILIATION_CRON ? 'reconcile_workflows'
      : controller.cron === MAINTENANCE_CRON ? 'scheduled_maintenance' : 'unknown_scheduled_trigger',
  }),
});
