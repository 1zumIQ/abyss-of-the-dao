import 'server-only';

import { WORKSHOP_WIKI_VISIBILITY_PATH, workshopRouteKindOfPath } from '@daoyuan/content/wiki-dataset/routes';
import { publicPathname } from '@daoyuan/i18n/routing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { boundaryPathname } from './boundary-path';
import { notFoundResponse } from './boundary-response';

type BrowsingFlag = { getBooleanValue(key: string, fallback: boolean): Promise<boolean> };

function browsingEnabled(flags: BrowsingFlag | undefined): Effect.Effect<boolean> {
  // An unreadable flag leaves Workshop browsing off.
  return portStep(() => flags?.getBooleanValue('workshop-wiki-browsing', false)).pipe(
    Effect.map((enabled) => enabled === true),
    Effect.catch(() => Effect.succeed(false)),
  );
}

/** Check before vinext can return a stored document, RSC payload or data resource. */
export function serveWorkshopWikiBrowsing(
  request: Request,
  flags: BrowsingFlag | undefined,
  dispatch: (request: Request) => Promise<Response>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const url = new URL(request.url);
    const requested = boundaryPathname(request);
    if (requested === null) return notFoundResponse();
    const pathname = publicPathname(requested)
      .replace(/\/$/u, '')
      .replace(/\.rsc$/u, '');
    const page = pathname.replace(/^\/(?:embed|modal|md(?:\/negotiated)?)\//u, '/');
    const visibility = pathname === WORKSHOP_WIKI_VISIBILITY_PATH;
    const sitemap = pathname === '/sitemap.xml' || pathname === '/sitemap.md';
    const workshopPage = workshopRouteKindOfPath(page) !== null;
    const workshopData = /^\/api\/v1\/workshop-(?:entries|lore|search)(?:\/|$)/u.test(pathname);
    if (!visibility && !sitemap && !workshopPage && !workshopData) return yield* portStep(() => dispatch(request));

    const enabled = yield* browsingEnabled(flags);
    if (!enabled && !sitemap) return notFoundResponse();
    if (visibility) {
      return new Response(null, {
        status: request.method === 'HEAD' ? 204 : 405,
        headers: { Allow: 'HEAD', 'Cache-Control': 'no-store' },
      });
    }

    // The two sitemap variants have separate Response Store keys. Builtin-only
    // sitemaps change only on the full refresh that a builtin Dataset triggers.
    if (sitemap && !enabled) {
      url.pathname = `/api/internal/builtin${pathname}`;
      request = new Request(url, request);
    }
    const response = yield* portStep(() => dispatch(request));
    // Keep vinext's cached content behind the flag. Browsers and downstream
    // caches must return here to check availability on their next request.
    const result = new Response(response.body, response);
    result.headers.set('Cache-Control', 'no-store');
    result.headers.set('CDN-Cache-Control', 'no-store');
    result.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
    return result;
  }));
}
