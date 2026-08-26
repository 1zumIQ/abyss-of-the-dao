import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';

import {
  runWorkshopScheduledMaintenance,
} from '#workshop/provider/scheduled-maintenance';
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
  runWorkshopRegistryMaintenanceInRequestContext,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  routeWorkshopCleanupQueueBatch,
} from '@/platform/providers/cloudflare/cleanup-consumers';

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

  async scheduled(controller, workerEnv, context) {
    registerWorkshopObservability();
    await runWorkshopScheduledMaintenance(
      controller.scheduledTime,
      workerEnv.DAOYUAN_ENVIRONMENT,
      {
        runRegistryMaintenance: () => (
          runWorkshopRegistryMaintenanceInRequestContext(
            request => Promise.resolve(
              handler.fetch(request, workerEnv, context),
            ),
            workerEnv,
          )
        ),
      },
    );
  },

  async queue(batch, workerEnv) {
    registerWorkshopObservability();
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
