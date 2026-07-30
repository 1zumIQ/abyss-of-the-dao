import handler from 'vinext/server/fetch-handler';

import {
  runWorkshopScheduledMaintenance,
} from '#workshop/provider/scheduled-maintenance';

export {
  WorkshopReleasePublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/publication';
export {
  WorkshopValidationWorkflow,
} from '@/platform/providers/cloudflare/workflows/validation';

export default {
  fetch(request, workerEnv, context) {
    return handler.fetch(request, workerEnv, context);
  },

  async scheduled(controller) {
    const result = await runWorkshopScheduledMaintenance(
      controller.scheduledTime,
    );
    console.info('[workshop-maintenance]', {
      event: 'completed',
      scheduledAt: new Date(controller.scheduledTime).toISOString(),
      assetExpiryClaimed: result.assets.expiry.claimedCount,
      assetGarbageCollectionClaimed:
        result.assets.garbageCollection.claimedCount,
      publicationCleanupClaimed: result.publicationCleanup.claimedCount,
    });
  },
} satisfies ExportedHandler<CloudflareEnv>;
