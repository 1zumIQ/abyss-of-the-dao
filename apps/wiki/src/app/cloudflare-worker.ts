import handler from 'vinext/server/fetch-handler';

import {
  rejectDirectCatalogSearchAssetRequest,
} from '#wiki/provider/catalog-search';
import {
  rejectDirectPrerenderAssetRequest,
  serveCanonicalCharacterPrerender,
} from '#wiki/provider/canonical-prerender-asset';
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
  prepareModalDescriptorRequest,
  rejectDirectModalDescriptorRequest,
} from '#wiki/provider/modal-descriptor-asset';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import {
  dispatchWeeklyCronRevalidation,
} from '@/modules/catalog/applause/server';

export default {
  async fetch(request, environment, context) {
    const privateModalDescriptorResponse = rejectDirectModalDescriptorRequest(request);
    if (privateModalDescriptorResponse) return privateModalDescriptorResponse;
    const privatePrerenderResponse = rejectDirectPrerenderAssetRequest(request);
    if (privatePrerenderResponse) return privatePrerenderResponse;
    const missingStaticAssetResponse = rejectMissingStaticAssetRequest(request);
    if (missingStaticAssetResponse) return missingStaticAssetResponse;
    const modalRouteResponse = rejectDirectModalRouteRequest(request);
    if (modalRouteResponse) return modalRouteResponse;
    const privateAssetResponse = rejectDirectCatalogSearchAssetRequest(request);
    if (privateAssetResponse) return privateAssetResponse;
    // Vinext executes this entry under Node while generating prerender output,
    // before a Cloudflare Assets binding exists. That pass must reach the
    // framework renderer; deployed requests use the materialized artifacts.
    let routedRequest: Request = request;
    if (environment.ASSETS) {
      const preparedRequest = await prepareModalDescriptorRequest(
        request,
        environment.ASSETS,
      );
      if (preparedRequest instanceof Response) return preparedRequest;
      routedRequest = preparedRequest;
      const canonicalPrerenderResponse = await serveCanonicalCharacterPrerender(
        routedRequest,
        environment.ASSETS,
      );
      if (canonicalPrerenderResponse) return canonicalPrerenderResponse;
    }
    const characterRegistryResponse = await serveCharacterRegistryAsset(
      request,
      environment.ASSETS,
    );
    if (characterRegistryResponse) return characterRegistryResponse;
    const imageResponse = await handleWikiImageOptimization(request, environment);
    if (imageResponse) return imageResponse;
    return handler.fetch(routedRequest, environment, context);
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
