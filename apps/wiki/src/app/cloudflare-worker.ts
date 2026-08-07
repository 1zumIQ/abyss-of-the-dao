import handler from 'vinext/server/fetch-handler';

import {
  handleWikiImageOptimization,
} from '#wiki/provider/image-optimization';
import {
  rejectDirectCatalogSearchAssetRequest,
} from '#wiki/provider/catalog-search';
import {
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  buildWeeklyCronRequest,
  readCronToken,
  wikiCronOrigin,
} from '@/modules/catalog/applause/server';

export default {
  async fetch(request, environment, context) {
    const modalRouteResponse = rejectDirectModalRouteRequest(request);
    if (modalRouteResponse) return modalRouteResponse;
    const privateAssetResponse = rejectDirectCatalogSearchAssetRequest(request);
    if (privateAssetResponse) return privateAssetResponse;
    const imageResponse = await handleWikiImageOptimization(request, environment);
    if (imageResponse) return imageResponse;
    return handler.fetch(request, environment, context);
  },

  async scheduled(controller, environment, context) {
    // Weekly Beijing Monday boundary: regenerate every Gallery version page
    // (previous-week Top N) and the rankings board subtree. The token var is
    // a deployment input; without it the cron stays disabled (fail closed).
    const token = readCronToken();
    if (!token) {
      console.info('[applause-cron]', {
        event: 'skipped',
        reason: 'missing APPLAUSE_CRON_TOKEN',
      });
      return;
    }
    const request = buildWeeklyCronRequest(wikiCronOrigin(), token);
    const response = await handler.fetch(request, environment, context);
    console.info('[applause-cron]', {
      event: 'completed',
      scheduledAt: new Date(controller.scheduledTime).toISOString(),
      status: response.status,
    });
  },
} satisfies ExportedHandler<CloudflareEnv>;
