import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';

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
} from '@/platform/providers/cloudflare/observability';
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  recoverWorkshopExpiredWorkflows,
} from '@/platform/providers/cloudflare/workflow-recovery';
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

export {
  WorkshopPublicationStepEntrypoint,
  WorkshopReleasePublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/publication';
export {
  WorkshopValidationWorkflow,
} from '@/platform/providers/cloudflare/workflows/validation';
export {
  WorkshopScriptReviewAgent,
} from '@/platform/providers/cloudflare/script-review-agent';
export {
  WorkshopScriptReviewOutbound,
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

const workshopCloudflareHandler = {
  fetch(request, workerEnv, context) {
    registerWorkshopObservability();
    // Request-error reports state the response progress and downstream cancellation.
    return runObservedWorkshopRequest(
      request,
      async () => handler.fetch(request, workerEnv, context),
    );
  },

  async scheduled(controller, workerEnv, _context) {
    registerWorkshopObservability();
    if (controller.cron === '*/10 * * * *') {
      await recoverWorkshopExpiredWorkflows(workerEnv, {
        getRegistryPublicationRecovery: () => (
          getWorkshopPublicationRegistryRuntime().recoveryService
        ),
        sendRegistryQueueMessage: publishWorkshopRegistryMetadataQueueMessage,
      });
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
    );
    await startScheduledWikiPublication(workerEnv);
  },

  async queue(batch, workerEnv, context) {
    registerWorkshopObservability();
    const handled = await routeWorkshopRegistryMetadataQueueBatch(
      batch,
      workerEnv,
      {
        getDrainer: () => (
          getWorkshopPublicationRegistryRuntime().metadataQueueDrainer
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
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  workshopCloudflareSentryOptions,
  workshopCloudflareHandler,
);
