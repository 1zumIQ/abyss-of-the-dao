import 'server-only';

import { WORKSHOP_WIKI_VISIBILITY_PATH, workshopRouteKindOfPath } from '@daoyuan/content/wiki-dataset/routes';
import { publicPathname } from '@daoyuan/i18n/routing';
import { notFoundResponse } from './boundary-response';

type BrowsingFlag = { getBooleanValue(key: string, fallback: boolean): Promise<boolean> };

async function browsingEnabled(flags: BrowsingFlag | undefined): Promise<boolean> {
  try {
    return await flags?.getBooleanValue('workshop-wiki-browsing', false) === true;
  } catch {
    return false;
  }
}

/** Check before vinext can return a stored document, RSC payload or data resource. */
export async function serveWorkshopWikiBrowsing(
  request: Request,
  flags: BrowsingFlag | undefined,
  dispatch: (request: Request) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  // The Worker already rejects undecodable paths at ingress.
  const pathname = publicPathname(decodeURIComponent(url.pathname).replace(/\/{2,}/gu, '/'))
    .replace(/\/$/u, '')
    .replace(/\.rsc$/u, '');
  const page = pathname.replace(/^\/(?:embed|modal|md(?:\/negotiated)?)\//u, '/');
  const visibility = pathname === WORKSHOP_WIKI_VISIBILITY_PATH;
  const sitemap = pathname === '/sitemap.xml' || pathname === '/sitemap.md';
  const workshopPage = workshopRouteKindOfPath(page) !== null;
  const workshopData = /^\/api\/v1\/workshop-(?:entries|search)(?:\/|$)/u.test(pathname);
  if (!visibility && !sitemap && !workshopPage && !workshopData) return dispatch(request);

  const enabled = await browsingEnabled(flags);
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
  const response = await dispatch(request);
  // Keep vinext's cached content behind the flag. Browsers and downstream
  // caches must return here to check availability on their next request.
  const result = new Response(response.body, response);
  result.headers.set('Cache-Control', 'no-store');
  result.headers.set('CDN-Cache-Control', 'no-store');
  result.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  return result;
}
