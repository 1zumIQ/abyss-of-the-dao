import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';
import { runInvocation } from '@daoyuan/monitoring/invocation';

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
import {
  registerWorkshopObservability,
  runObservedWorkshopRequest,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability-server';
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
  WorkshopScriptReviewAgent,
} from '@/platform/providers/cloudflare/script-review-agent';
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
export {
  WorkshopWikiSummaryAgent,
} from '@/platform/providers/cloudflare/wiki-summary-agent';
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

async function runScheduledPass(controller: ScheduledController, workerEnv: CloudflareEnv): Promise<void> {
  registerWorkshopObservability();
  const budget = AbortSignal.timeout(SCHEDULED_PASS_BUDGET_MS);
  if (controller.cron === '*/10 * * * *') {
    await reconcileWorkshopWorkflows(workerEnv, budget);
    return;
  }
  if (controller.cron !== '10 */2 * * *') {
    throw new Error('Unknown Workshop scheduled trigger');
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
  registerWorkshopObservability();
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
  // A request is listed as in flight in its isolate, without a start record:
  // Workers Logs already records its URL. Background entry points announce theirs.
  fetch: (request, workerEnv, context) => runInvocation(
    { trigger: 'fetch', operation: 'handle_request', path: new URL(request.url).pathname },
    async () => {
      const regionalResponse = checkWorkshopRegionalIngress(request);
      if (regionalResponse) return regionalResponse;
      const ingressResponse = await checkArtifactIngress(request, workerEnv);
      if (ingressResponse) return ingressResponse;
      registerWorkshopObservability();
      // Request-error reports state the response progress and downstream cancellation.
      return runObservedWorkshopRequest(
        request,
        async () => handler.fetch(request, workerEnv, context),
      );
    },
  ),

  scheduled: (controller, workerEnv, _context) => runInvocation(
    {
      trigger: 'scheduled',
      operation: controller.cron === '*/10 * * * *' ? 'reconcile_workflows' : 'scheduled_maintenance',
    },
    () => runScheduledPass(controller, workerEnv),
    { announce: true },
  ),

  queue: (batch, workerEnv, context) => runInvocation(
    {
      trigger: 'queue',
      operation: batch.queue,
      ...(batch.messages.length === 1 ? { workItemId: batch.messages[0]!.id } : {}),
      size: batch.messages.length,
    },
    () => consumeQueueBatch(batch, workerEnv, context),
    { announce: true },
  ),
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  workshopCloudflareSentryOptions,
  workshopCloudflareHandler,
);
