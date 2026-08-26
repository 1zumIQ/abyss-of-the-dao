import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';

import {
  runWorkshopScheduledMaintenance,
} from '@/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance';
import {
  loadWorkshopImageAssetMaintenanceOperations,
} from '@/app/workshop/api/_lib/image-asset-maintenance-operations';
import {
  getWorkshopPublicationCleanupService,
} from '@/modules/publication/server/cleanup-runtime';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  routeWorkshopCleanupQueueBatch,
} from '@/platform/providers/cloudflare/cleanup-consumers';
import {
  routeWorkshopRegistryMetadataQueueBatch,
} from '@/platform/providers/cloudflare/registry-metadata-consumer';
import {
  publishWorkshopRegistryMetadataQueueMessage,
} from '@/modules/registry/server/metadata-queue-publisher';
import {
  getWorkshopPublicationRegistryRuntime,
} from '@/modules/publication/server/registry-publication-runtime';

export {
  WorkshopReleasePublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/publication';
export {
  WorkshopValidationWorkflow,
} from '@/platform/providers/cloudflare/workflows/validation';

const workshopCloudflareHandler = {
  fetch(request, workerEnv, context) {
    registerWorkshopObservability();
    return handler.fetch(request, workerEnv, context);
  },

  async scheduled(controller, workerEnv, _context) {
    registerWorkshopObservability();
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
        refreshConsumerPages: () => refreshWorkshopConsumerPages(
          request => Promise.resolve(
            handler.fetch(request, workerEnv, context),
          ),
          workerEnv,
        ),
        sendQueueMessage: publishWorkshopRegistryMetadataQueueMessage,
      },
    );
    if (handled) return;
    await routeWorkshopCleanupQueueBatch(batch, workerEnv, {
      getAssetService: loadWorkshopImageAssetMaintenanceOperations,
      getPublicationService: getWorkshopPublicationCleanupService,
    });
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  workshopCloudflareSentryOptions,
  workshopCloudflareHandler,
);
