import * as Sentry from '@sentry/cloudflare';
import { WorkerEntrypoint } from 'cloudflare:workers';
import handler from 'vinext/server/fetch-handler';
import { runInvocation } from '@daoyuan/monitoring/invocation';
import { runObservedRequest } from '@daoyuan/monitoring/response-lifecycle';

import {
  rejectDirectCatalogSearchAssetRequest,
} from '@/platform/providers/catalog-search-assets';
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
  WikiCatalogPointer,
  wikiCatalogPointer,
} from '@/platform/providers/cloudflare/catalog-pointer';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import { serveWorkshopWikiBrowsing } from '@/platform/providers/cloudflare/workshop-wiki-browsing';
import { checkWikiRegionalIngress } from '@/platform/providers/cloudflare/regional-ingress';
import { checkApplauseIngress } from '@/platform/providers/cloudflare/applause-ingress';
import { checkShareIngress } from '@/platform/providers/cloudflare/share-ingress';
import { serveNegotiatedMarkdown } from '@/platform/providers/cloudflare/negotiated-markdown';
import {
  dispatchWeeklyCronRevalidation,
} from '@/platform/applause';
import { serveCatalogRequest } from '@/platform/catalog/unavailable';
import {
  WIKI_PAGE_REFRESH_ROUTE_PATH,
  WIKI_PAGE_REFRESH_TOKEN_HEADER,
  wikiPageRefreshTargetSchema,
  wikiPageRefreshToken,
} from '@/platform/catalog/page-refresh-target';

export { WikiCatalogPointer };

/** Routes only this Worker's own entrypoints dispatch to. */
const INTERNAL_ROUTE_PREFIX = '/api/internal/';
const WIKI_INTERNAL_ORIGIN = 'https://wiki.internal';

/**
 * Whether a public request names an internal route, as the framework will
 * match it: it decodes each segment first, so `/api/%69nternal/...` is one.
 * An undecodable path is treated as one too.
 */
function namesInternalRoute(request: Request): boolean {
  const { pathname } = new URL(request.url);
  try {
    return decodeURIComponent(pathname).replace(/\/{2,}/gu, '/').startsWith(INTERNAL_ROUTE_PREFIX);
  } catch {
    return true;
  }
}

// Image failures run in this entrypoint's own invocation, so it needs its own client.
export const WikiImageBinding = Sentry.withSentry(
  wikiCloudflareSentryOptions,
  class WikiImageBinding extends WorkerEntrypoint<CloudflareEnv> {
    async fetch(request: Request): Promise<Response> {
      return runInvocation(
        { trigger: 'rpc', operation: 'optimize_wiki_image', path: new URL(request.url).pathname },
        async () => await handleWikiImageOptimization(request, this.env)
          ?? new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }),
      );
    }
  },
);

/**
 * The catalog pointer as the Workshop's publication Workflow calls it over
 * its service binding: the pointer it reads before projecting and the
 * compare-and-set that publishes a catalog. Every prototype member is
 * callable over RPC, so this exposes these two and nothing else.
 */
export class WikiCatalogPointerBinding extends WorkerEntrypoint<CloudflareEnv> {
  read(): Promise<string | null> {
    return wikiCatalogPointer(this.env.WIKI_CATALOG_POINTER).read();
  }

  advance(request: string): Promise<string> {
    return wikiCatalogPointer(this.env.WIKI_CATALOG_POINTER).advance(request);
  }
}

/**
 * Purges the stored pages of a refresh target, which only the catalog pointer
 * Durable Object sends. It runs the internal route through the framework so
 * the purge has a request context, and settles once the route reports the
 * purge complete.
 */
export class WikiPageRefresh extends WorkerEntrypoint<CloudflareEnv> {
  refresh(target: string): Promise<void> {
    return runInvocation(
      { trigger: 'rpc', operation: 'refresh_wiki_pages' },
      () => this.#purge(target),
      { announce: true },
    );
  }

  /** Not an RPC method: runtime-private names stay off the entrypoint's RPC surface. */
  async #purge(target: string): Promise<void> {
    const body = JSON.stringify(wikiPageRefreshTargetSchema.parse(JSON.parse(target)));
    const request = new Request(new URL(WIKI_PAGE_REFRESH_ROUTE_PATH, WIKI_INTERNAL_ORIGIN), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [WIKI_PAGE_REFRESH_TOKEN_HEADER]: wikiPageRefreshToken(),
      },
      body,
      redirect: 'manual',
    });
    const response = await serveCatalogRequest(request, () => handler.fetch(request, this.env, this.ctx));
    await response.body?.cancel().catch(() => undefined);
    if (response.status !== 204) throw new Error(`The Wiki page refresh returned HTTP ${response.status}`);
  }
}

async function serveWikiRequest(
  ...[request, environment, context]: Parameters<NonNullable<ExportedHandler<CloudflareEnv>['fetch']>>
): Promise<Response> {
  if (namesInternalRoute(request)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const regionalResponse = checkWikiRegionalIngress(request);
  if (regionalResponse) return regionalResponse;
  const ingressResponse = await checkApplauseIngress(request, environment);
  if (ingressResponse) return ingressResponse;
  const shareIngressResponse = await checkShareIngress(request, environment);
  if (shareIngressResponse) return shareIngressResponse;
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
  return runObservedRequest(() => serveWorkshopWikiBrowsing(request, environment.WIKI_FLAGS, (admitted) =>
    serveCatalogRequest(admitted, async () => {
      const dispatch = (routed: Request) => handler.fetch(routed, environment, context);
      return await serveNegotiatedMarkdown(admitted, dispatch)
        ?? dispatch(normalizeModalRscRequest(admitted));
    }),
  ));
}

async function revalidateWeekly(
  ...[controller, environment, context]: Parameters<NonNullable<ExportedHandler<CloudflareEnv>['scheduled']>>
): Promise<void> {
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
}

const wikiCloudflareHandler = {
  // A request is listed as in flight in its isolate, without a start record:
  // Workers Logs already records its URL. Background entry points announce theirs.
  fetch: (request, environment, context) => runInvocation(
    { trigger: 'fetch', operation: 'handle_request', path: new URL(request.url).pathname },
    () => serveWikiRequest(request, environment, context),
  ),

  scheduled: (controller, environment, context) => runInvocation(
    { trigger: 'scheduled', operation: 'weekly_applause_revalidation' },
    () => revalidateWeekly(controller, environment, context),
    { announce: true },
  ),
} satisfies ExportedHandler<CloudflareEnv>;

export default Sentry.withSentry<CloudflareEnv>(
  wikiCloudflareSentryOptions,
  wikiCloudflareHandler,
);
