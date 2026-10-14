import handler from 'vinext/server/fetch-handler';
import { handleNotificationSocket } from '@/platform/providers/cloudflare/notifications/socket';

export {
  SharedFeedActor,
  InboxActor,
  NotificationActor,
} from '@/platform/providers/cloudflare/notifications/actors';

import {
  rejectDirectCatalogSearchAssetRequest,
} from '#wiki/provider/catalog-search';
import {
  serveCharacterRegistryAsset,
} from '#wiki/provider/character-registry-asset';
import {
  handleWikiImageOptimization,
} from '#wiki/provider/image-optimization';
import {
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import {
  dispatchWeeklyCronRevalidation,
} from '@/modules/catalog/applause/server';

export default {
  async fetch(request, environment, context) {
    const notificationSocketResponse = await handleNotificationSocket(request, environment);
    if (notificationSocketResponse) return notificationSocketResponse;
    const privateAssetResponse = rejectDirectCatalogSearchAssetRequest(request);
    if (privateAssetResponse) return privateAssetResponse;
    const missingStaticAssetResponse = rejectMissingStaticAssetRequest(request);
    if (missingStaticAssetResponse) return missingStaticAssetResponse;
    const modalRouteResponse = rejectDirectModalRouteRequest(request);
    if (modalRouteResponse) return modalRouteResponse;
    const characterRegistryResponse = await serveCharacterRegistryAsset(
      request,
      environment.ASSETS,
    );
    if (characterRegistryResponse) return characterRegistryResponse;
    const imageResponse = await handleWikiImageOptimization(request, environment);
    if (imageResponse) return imageResponse;
    return handler.fetch(request, environment, context);
  },

  async scheduled(controller, environment, context) {
    // Weekly Beijing Monday boundary: regenerate every Gallery version page
    // (previous-week Top N) and the rankings board subtree. Dispatched
    // through the real fetch handler so the route runs with a request
    // context (edge purge included).
    await dispatchWeeklyCronRevalidation(
      async (request) => handler.fetch(request, environment, context),
      {
        log(record) {
          console.info('[applause-cron]', {
            scheduledAt: new Date(controller.scheduledTime).toISOString(),
            ...record,
          });
        },
      },
    );
  },
} satisfies ExportedHandler<CloudflareEnv>;
