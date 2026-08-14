import handler from 'vinext/server/fetch-handler';
import * as Sentry from '@sentry/cloudflare';

import {
  runWorkshopScheduledMaintenance,
  runWorkshopWorkflowDispatchMaintenance,
} from '#workshop/provider/scheduled-maintenance';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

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

  async scheduled(controller) {
    registerWorkshopObservability();
    try {
      await (
        controller.cron === '* * * * *'
          ? runWorkshopWorkflowDispatchMaintenance()
          : runWorkshopScheduledMaintenance(controller.scheduledTime)
      );
    } catch (error) {
      reportWorkshopFailure(error, {
        level: 'error',
        boundary: 'scheduled',
        subsystem: 'monitoring',
        operation: 'run_scheduled_maintenance',
      });
      throw error;
    }
  },
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  workshopCloudflareSentryOptions,
  workshopCloudflareHandler,
);
