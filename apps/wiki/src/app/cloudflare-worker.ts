import { ResponseStoreRetentionWorkflow as Retention } from '@daoyuan/cache/response-store-retention';
import { WorkerEntrypoint } from 'cloudflare:workers';
import * as Data from 'effect/Data';
import handler from 'vinext/server/fetch-handler';
import { runObservedRequest } from '@daoyuan/monitoring/response-lifecycle';

import {
  serveCharacterRegistryAsset,
} from '#wiki/provider/character-registry-asset';
import {
  handleWikiImageOptimization,
  resolveWikiImageOptimizationRequest,
  WIKI_IMAGE_CACHE_PROPS,
} from '#wiki/provider/image-optimization';
import {
  normalizeModalRscRequest,
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  WikiCatalogPointer as WikiCatalogPointerClass,
  wikiCatalogPointer,
} from '@/platform/providers/cloudflare/catalog-pointer';
import {
  wikiDurableObject,
  wikiEntrypoint,
  wikiWorkerHandler,
  wikiWorkflow,
} from '@/platform/providers/cloudflare/entry';
import { wikiCloudflareSentryOptions } from '#wiki/provider/observability';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import { boundaryPathname } from '@/platform/providers/cloudflare/boundary-path';
import { serveWorkshopWikiBrowsing } from '@/platform/providers/cloudflare/workshop-wiki-browsing';
import { serveWorldMapVisibility } from '@/platform/providers/cloudflare/world-map-visibility';
import { checkWikiRegionalIngress } from '@/platform/providers/cloudflare/regional-ingress';
import { checkApplauseIngress } from '@/platform/providers/cloudflare/applause-ingress';
import { checkShareIngress } from '@/platform/providers/cloudflare/share-ingress';
import { serveMarkdownRepresentation } from '@/platform/providers/cloudflare/markdown-representation';
// Not through the module's index, whose handlers bring Redis and Auth into every isolate's start.
import { dispatchWeeklyCronRevalidation } from '@/platform/applause/cron-revalidate';
import { runWithCatalogRequestScope } from '@/platform/catalog/request-scope';
import { serveCatalogRequest } from '@/platform/catalog/unavailable';
import {
  WIKI_PAGE_REFRESH_ROUTE_PATH,
  WIKI_PAGE_REFRESH_TOKEN_HEADER,
  wikiPageRefreshTargetSchema,
  wikiPageRefreshToken,
} from '@/platform/catalog/page-refresh-target';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { WikiSubjectReads } from '@daoyuan/sharing/og';
import { wikiSubjectReads } from '@/platform/sharing/subject-reads';

/**
 * The catalog pointer. Every catalog render reads it, so its reads are listed
 * without a start record; its alarm, which purges published pages, announces
 * itself and reports what it throws.
 */
export const WikiCatalogPointer = wikiDurableObject(wikiCloudflareSentryOptions, WikiCatalogPointerClass, {
  label: 'wiki_catalog_pointer',
  operations: { alarm: 'purge_wiki_catalog_pages' },
});
export type WikiCatalogPointer = WikiCatalogPointerClass;

/** Routes only this Worker's own entrypoints dispatch to. */
const INTERNAL_ROUTE_PREFIX = '/api/internal/';
const WIKI_INTERNAL_ORIGIN = 'https://wiki.internal';

/** Whether a public request names an internal route. An undecodable path is treated as one. */
function namesInternalRoute(request: Request): boolean {
  return boundaryPathname(request)?.startsWith(INTERNAL_ROUTE_PREFIX) ?? true;
}

class WikiImageBindingClass extends WorkerEntrypoint<CloudflareEnv> {
  fetch(request: Request): Promise<Response> {
    const { env } = this;
    return runPromise(Effect.map(
      portStep(() => handleWikiImageOptimization(request, env)),
      (response) => response ?? new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }),
    ));
  }
}

// Image failures run in this entrypoint's own invocation, so it needs its own client.
export const WikiImageBinding = wikiEntrypoint(wikiCloudflareSentryOptions, WikiImageBindingClass, {
  label: 'wiki_image',
  operations: { fetch: 'optimize_wiki_image' },
  // The Worker reaches it over its service binding.
  identify: { fetch: () => ({ trigger: 'rpc' }) },
});
export type WikiImageBinding = WikiImageBindingClass;

/**
 * The catalog pointer as the Workshop's publication Workflow calls it over
 * its service binding: the pointer it reads before projecting and the
 * compare-and-set that publishes a catalog. Every prototype member is
 * callable over RPC, so this exposes these two and nothing else.
 */
class WikiCatalogPointerBindingClass extends WorkerEntrypoint<CloudflareEnv> {
  read(): Promise<string | null> {
    return wikiCatalogPointer(this.env.WIKI_CATALOG_POINTER).read();
  }

  advance(request: string): Promise<string> {
    return wikiCatalogPointer(this.env.WIKI_CATALOG_POINTER).advance(request);
  }
}

export const WikiCatalogPointerBinding = wikiEntrypoint(wikiCloudflareSentryOptions, WikiCatalogPointerBindingClass, {
  label: 'wiki_catalog_pointer_binding',
});
export type WikiCatalogPointerBinding = WikiCatalogPointerBindingClass;

/**
 * The one subject a social image shows, as the OG Worker reads it over its
 * service binding: only what a page of this deployment would show now.
 */
class WikiSubjectBindingClass extends WorkerEntrypoint<CloudflareEnv> implements WikiSubjectReads {
  readCharacter(...[version, name]: Parameters<WikiSubjectReads['readCharacter']>): Promise<unknown> {
    return runWithCatalogRequestScope(() => wikiSubjectReads.readCharacter(version, name));
  }

  readEntry(...[entryKind, entryId]: Parameters<WikiSubjectReads['readEntry']>): Promise<unknown> {
    return runWithCatalogRequestScope(() => wikiSubjectReads.readEntry(entryKind, entryId));
  }
}

export const WikiSubjectBinding = wikiEntrypoint(wikiCloudflareSentryOptions, WikiSubjectBindingClass, {
  label: 'wiki_subject',
});
export type WikiSubjectBinding = WikiSubjectBindingClass;

/** The framework's answer to a page refresh, when it is not the purge's 204. */
class WikiPageRefreshRejected extends Data.TaggedError('WikiPageRefreshRejected')<{
  readonly reason: 'unexpected_status';
  readonly status: number;
}> {}

/**
 * Purges the stored pages of a refresh target, which only the catalog pointer
 * Durable Object sends. It runs the internal route through the framework so
 * the purge has a request context, and settles once the route reports the
 * purge complete.
 */
class WikiPageRefreshClass extends WorkerEntrypoint<CloudflareEnv> {
  refresh(target: string): Promise<void> {
    return this.#purge(target);
  }

  /** Not an RPC method: runtime-private names stay off the entrypoint's RPC surface. */
  #purge(target: string): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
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
      const response = yield* portStep(() => serveCatalogRequest(request, () => handler.fetch(request, this.env, this.ctx)));
      // The purge outcome is the status alone; a body that refuses to cancel
      // (already errored or closed) changes nothing the catalog pointer acts on.
      yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
      if (response.status !== 204) {
        // Workers RPC keeps the tag, reason and status for the catalog pointer that logs it.
        return yield* Effect.fail(new WikiPageRefreshRejected({ reason: 'unexpected_status', status: response.status }));
      }
    }));
  }
}

/** Each purge is an announced invocation of its own. */
export const WikiPageRefresh = wikiEntrypoint(wikiCloudflareSentryOptions, WikiPageRefreshClass, {
  label: 'wiki_page_refresh',
  operations: { refresh: 'refresh_wiki_pages' },
  announce: ['refresh'],
});
export type WikiPageRefresh = WikiPageRefreshClass;

const serveWikiRequest = Effect.fn('wiki.worker.serve-request')(function* (
  ...[request, environment, context]: Parameters<NonNullable<ExportedHandler<CloudflareEnv>['fetch']>>
): Effect.fn.Return<Response, unknown> {
  if (namesInternalRoute(request)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const regionalResponse = checkWikiRegionalIngress(request);
  if (regionalResponse) return regionalResponse;
  const ingressResponse = yield* portStep(() => checkApplauseIngress(request, environment));
  if (ingressResponse) return ingressResponse;
  const shareIngressResponse = yield* portStep(() => checkShareIngress(request, environment));
  if (shareIngressResponse) return shareIngressResponse;
  const worldMapVisibilityResponse = yield* portStep(() => serveWorldMapVisibility(request, environment.WIKI_FLAGS));
  if (worldMapVisibilityResponse) return worldMapVisibilityResponse;
  const missingStaticAssetResponse = rejectMissingStaticAssetRequest(request);
  if (missingStaticAssetResponse) return missingStaticAssetResponse;
  const modalRouteResponse = rejectDirectModalRouteRequest(request);
  if (modalRouteResponse) return modalRouteResponse;
  const characterRegistryResponse = yield* portStep(() => serveCharacterRegistryAsset(
    request,
    environment.ASSETS,
  ));
  if (characterRegistryResponse) return characterRegistryResponse;
  const imageRequest = resolveWikiImageOptimizationRequest(request);
  if (imageRequest instanceof Response) return imageRequest;
  if (imageRequest) {
    // Images are public and independent of request headers. Validate before
    // the cache so HEAD and malformed requests retain their existing errors.
    // The props name the output, so the cache entry outlives this version.
    const imageResponse = yield* portStep(() => context.exports.WikiImageBinding({ props: WIKI_IMAGE_CACHE_PROPS }).fetch(
      new Request(request.url),
    ));
    const cacheStatus = imageResponse.headers.get('CF-Cache-Status');
    if (!cacheStatus) return imageResponse;
    const response = new Response(imageResponse.body, imageResponse);
    response.headers.set('X-Wiki-Image-Cache', cacheStatus);
    return response;
  }
  // Request-error reports state the response progress and downstream cancellation.
  // Each framework request pins one published catalog for its whole render,
  // and unusable published bytes answer an uncached, retryable 503.
  return yield* portStep(() => runObservedRequest(() => serveWorkshopWikiBrowsing(request, environment.WIKI_FLAGS, (admitted) =>
    serveCatalogRequest(admitted, () => serveMarkdownRepresentation(admitted, (routed) => (
      handler.fetch(normalizeModalRscRequest(routed), environment, context)
    ))),
  )));
});

const revalidateWeekly = Effect.fn('wiki.worker.revalidate-weekly')(function* (
  ...[controller, environment, context]: Parameters<NonNullable<ExportedHandler<CloudflareEnv>['scheduled']>>
): Effect.fn.Return<void, unknown> {
  // Weekly Beijing Monday boundary: regenerate every Gallery version page
  // (previous-week Top N) and the rankings board subtree. Dispatched
  // through the real fetch handler so the route runs with a request
  // context (edge purge included).
  yield* portStep(() => dispatchWeeklyCronRevalidation(
    WIKI_INTERNAL_ORIGIN,
    (request) => serveCatalogRequest(request, () => handler.fetch(request, environment, context)),
    {
      scheduledTime: controller.scheduledTime,
      log(record) {
        console.info('[applause-cron]', {
          scheduledAt: new Date(controller.scheduledTime).toISOString(),
          ...record,
        });
      },
    },
  ));
});

const wikiCloudflareHandler = {
  fetch: (request, environment, context) => runPromise(serveWikiRequest(request, environment, context)),
  scheduled: (controller, environment, context) => runPromise(revalidateWeekly(controller, environment, context)),
} satisfies ExportedHandler<CloudflareEnv>;

/**
 * A request is listed as in flight in its isolate, without a start record:
 * Workers Logs already records its URL. The weekly Cron pass announces itself.
 */
export default wikiWorkerHandler(wikiCloudflareSentryOptions, wikiCloudflareHandler, {
  scheduled: () => ({ operation: 'weekly_applause_revalidation' }),
});

export const ResponseStoreRetentionWorkflow = wikiWorkflow(wikiCloudflareSentryOptions, Retention, 'retire_response_store');
