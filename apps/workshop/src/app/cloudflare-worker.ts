import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';

import {
  runWorkshopScheduledMaintenance,
} from '#workshop/provider/scheduled-maintenance';
import {
  getWorkshopImageAssetMaintenanceService,
} from '@/app/workshop/api/_lib/image-asset-runtime';
import {
  getWorkshopPublicationCleanupService,
} from '@/modules/publication/server/cleanup-runtime';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability';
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

  async scheduled(controller, workerEnv) {
    registerWorkshopObservability();
    await runWorkshopScheduledMaintenance(
      controller.scheduledTime,
      workerEnv.DAOYUAN_ENVIRONMENT,
    );
  },

  async queue(batch, workerEnv) {
    registerWorkshopObservability();
    await routeWorkshopCleanupQueueBatch(batch, workerEnv, {
      getAssetService: getWorkshopImageAssetMaintenanceService,
      getPublicationService: getWorkshopPublicationCleanupService,
    });
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  workshopCloudflareSentryOptions,
  workshopCloudflareHandler,
);
