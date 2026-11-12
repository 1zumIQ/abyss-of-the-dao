import * as Sentry from '@sentry/cloudflare';
import { WorkerEntrypoint } from 'cloudflare:workers';
import handler from 'vinext/server/fetch-handler';
import { runObservedRequest } from '@daoyuan/monitoring/response-lifecycle';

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
  normalizeModalRscRequest,
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  wikiCloudflareSentryOptions,
} from '#wiki/provider/observability';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import { checkApplauseIngress } from '@/platform/providers/cloudflare/applause-ingress';
import {
  dispatchWeeklyCronRevalidation,
} from '@/platform/applause';
import { serveCatalogRequest } from '@/platform/catalog/unavailable';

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
    const ingressResponse = await checkApplauseIngress(request, environment);
    if (ingressResponse) return ingressResponse;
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
    // Each framework request pins one published catalog for its whole render,
    // and unusable published bytes answer an uncached, retryable 503.
    return runObservedRequest(async () => serveCatalogRequest(
      request,
      () => handler.fetch(normalizeModalRscRequest(request), environment, context),
    ));
  },

  async scheduled(controller, environment, context) {
    // Weekly Beijing Monday boundary: regenerate every Gallery version page
    // (previous-week Top N) and the rankings board subtree. Dispatched
    // through the real fetch handler so the route runs with a request
    // context (edge purge included).
    await dispatchWeeklyCronRevalidation(
      async (request) => serveCatalogRequest(request, () => handler.fetch(request, environment, context)),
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
