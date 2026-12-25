import 'server-only';

import {
  isWorkshopWikiPath,
  readLegacyWorkshopPath,
  WORKSHOP_WIKI_VISIBILITY_PATH,
} from '@daoyuan/content/wiki-dataset/routes';
import { publicPathname } from '@daoyuan/i18n/routing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { boundaryPathname } from './boundary-path';
import { wikiResponseHeaders } from '../response-headers';
import { notFoundResponse } from './boundary-response';

type BrowsingFlag = { getBooleanValue(key: string, fallback: boolean): Promise<boolean> };

const recordOnce = createRepeatedFailures<string>();

/** An unreadable flag leaves Workshop browsing off, which every such request repeats until it can be read. */
const browsingClosed = (reason: 'flags-unbound' | 'flag-unreadable', error?: unknown) => Effect.sync(() => {
  recordOnce(reason, (suppressedRecords) => logWikiServerFailure({
    event: 'wiki_workshop_browsing_flag_unavailable',
    operation: 'read_workshop_browsing_flag',
    reason,
    suppressedRecords,
  }, error, 'warning'));
  return false;
});

const browsingEnabled = Effect.fn('wiki.workshop-browsing.read-flag')(function* (flags: BrowsingFlag | undefined) {
  if (flags === undefined) return yield* browsingClosed('flags-unbound');
  return yield* portStep(() => flags.getBooleanValue('workshop-wiki-browsing', false)).pipe(
    Effect.catch((error) => browsingClosed('flag-unreadable', error)),
  );
});

/** Whether Workshop content may be shown, for a request the Worker entry does not check. */
export const workshopBrowsingEnabled = Effect.fn('wiki.workshop-browsing.enabled')(function* () {
  // Vinext's Node prerender server loads this graph, so the scheme stays out of it until a request asks.
  const { env } = yield* portStep(() => import('cloudflare:workers') as Promise<Readonly<{ env: { WIKI_FLAGS?: BrowsingFlag } }>>);
  return yield* browsingEnabled(env.WIKI_FLAGS);
});

/** Discovery documents that list the Workshop beside the builtin editions, each with a builtin-only variant. */
const DISCOVERY_PATHS = new Set(['/sitemap.xml', '/sitemap.md', '/md']);

/**
 * Answers a Workshop address of before `/vws`: a page redirects to its current
 * address with its locale and query, so one address is read, indexed and
 * stored. An embed, Modal or Markdown request is served in place, because its
 * client waits for that response.
 */
function currentWorkshopRequest(request: Request, requested: string): Request | Response {
  const unprefixed = publicPathname(requested);
  const legacy = readLegacyWorkshopPath(unprefixed);
  if (legacy === null) return request;
  const locale = requested.slice(0, requested.length - unprefixed.length);
  const url = new URL(request.url);
  url.pathname = `${locale}${legacy.transport}${legacy.path}`;
  if (legacy.transport !== '') return new Request(url, request);
  return new Response(null, { status: 307, headers: wikiResponseHeaders({ Location: `${url.pathname}${url.search}` }) });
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
    const visibility = pathname === WORKSHOP_WIKI_VISIBILITY_PATH;
    const discovery = DISCOVERY_PATHS.has(pathname);
    const workshopPage = readLegacyWorkshopPath(pathname) !== null
      || isWorkshopWikiPath(pathname.replace(/^\/(?:embed|modal|md)(?=\/)/u, ''));
    const workshopData = /^\/api\/v1\/workshop-(?:entries|lore|search)(?:\/|$)/u.test(pathname);
    if (!visibility && !discovery && !workshopPage && !workshopData) return yield* portStep(() => dispatch(request));

    const enabled = yield* browsingEnabled(flags);
    if (!enabled && !discovery) return notFoundResponse();
    if (visibility) {
      return new Response(null, {
        status: request.method === 'HEAD' ? 204 : 405,
        headers: { Allow: 'HEAD', 'Cache-Control': 'no-store' },
      });
    }

    // The two variants have separate Response Store keys. A builtin-only
    // document changes only on the full refresh that a builtin Dataset triggers.
    if (discovery && !enabled) {
      url.pathname = `/api/internal/builtin${pathname}`;
      request = new Request(url, request);
    }
    const current = currentWorkshopRequest(request, requested);
    const response = current instanceof Response ? current : yield* portStep(() => dispatch(current));
    // Keep vinext's cached content behind the flag. Browsers and downstream
    // caches must return here to check availability on their next request.
    const result = new Response(response.body, response);
    result.headers.set('Cache-Control', 'no-store');
    result.headers.set('CDN-Cache-Control', 'no-store');
    result.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
    return result;
  }));
}
