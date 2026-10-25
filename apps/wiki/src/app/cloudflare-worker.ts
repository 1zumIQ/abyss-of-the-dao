import * as Sentry from '@sentry/cloudflare';
import { WorkerEntrypoint } from 'cloudflare:workers';
import handler from 'vinext/server/fetch-handler';
import { runObservedWikiRequest } from '@daoyuan/wiki-observability/server/request-lifecycle';
import { handleNotificationSocket } from '@daoyuan/notifications/server/actors';
import { wikiNotificationFailures } from '@/platform/notifications/failures';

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
  resolveWikiImageOptimizationRequest,
} from '#wiki/provider/image-optimization';
import {
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  wikiCloudflareSentryOptions,
} from '#wiki/provider/observability';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import {
  dispatchWeeklyCronRevalidation,
} from '@/modules/catalog/applause/server';

// Image failures run in this entrypoint's own invocation, so it needs its own client.
export const WikiImageBinding = Sentry.withSentry(
  wikiCloudflareSentryOptions,
  class WikiImageBinding extends WorkerEntrypoint<CloudflareEnv> {
    async fetch(request: Request): Promise<Response> {
      return await handleWikiImageOptimization(request, this.env)
        ?? new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
  },
);

const wikiCloudflareHandler = {
  async fetch(request, environment, context) {
    const notificationSocketResponse = await handleNotificationSocket(request, environment, wikiNotificationFailures);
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
    const imageRequest = resolveWikiImageOptimizationRequest(request);
    if (imageRequest instanceof Response) return imageRequest;
    if (imageRequest) {
      // Images are public and independent of request headers. Validate before
      // the cache so HEAD and malformed requests retain their existing errors.
      const imageResponse = await context.exports.WikiImageBinding.fetch(
        new Request(request.url),
      );
      const cacheStatus = imageResponse.headers.get('CF-Cache-Status');
      if (!cacheStatus) return imageResponse;
      const response = new Response(imageResponse.body, imageResponse);
      response.headers.set('X-Wiki-Image-Cache', cacheStatus);
      return response;
    }
    // Request-error reports state the response progress and downstream cancellation.
    return runObservedWikiRequest(async () => handler.fetch(request, environment, context));
  },

  async scheduled(controller, environment, context) {
    // Weekly Beijing Monday boundary: regenerate every Gallery version page
    // (previous-week Top N) and the rankings board subtree. Dispatched
    // through the real fetch handler so the route runs with a request
    // context (edge purge included).
    await dispatchWeeklyCronRevalidation(
      async (request) => handler.fetch(request, environment, context),
      {
        scheduledTime: controller.scheduledTime,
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

export default Sentry.withSentry<CloudflareEnv>(
  wikiCloudflareSentryOptions,
  wikiCloudflareHandler,
);
