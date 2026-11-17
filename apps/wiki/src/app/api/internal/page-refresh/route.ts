import { secretsEqual } from '@daoyuan/crypto/secret';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

import { purgeWikiPages } from '#wiki/provider/page-cache';
import { requireWikiDatasetReader } from '@/platform/catalog';
import { planWikiPageRefresh } from '@/platform/catalog/page-refresh';
import {
  WIKI_PAGE_REFRESH_ROUTE_PATH,
  WIKI_PAGE_REFRESH_TOKEN_HEADER,
  wikiPageRefreshTargetSchema,
  wikiPageRefreshToken,
} from '@/platform/catalog/page-refresh-target';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const answer = (status: number) => new Response(null, { status, headers: NO_STORE_HEADERS });
const methodNotAllowed = () => answer(405);

/**
 * Purges the stored pages a catalog change makes stale. Only the Worker's
 * own `WikiPageRefresh` entrypoint reaches this route: it sends this
 * isolate's refresh token, and the Worker entry also answers public requests
 * under `/api/internal/` with a 404. A 204 means the purge completed, which
 * the catalog pointer records as refreshed.
 */
export async function POST(request: Request) {
  const presented = request.headers.get(WIKI_PAGE_REFRESH_TOKEN_HEADER);
  if (presented === null || !secretsEqual(presented, wikiPageRefreshToken())) return answer(404);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return answer(400);
  }
  const target = wikiPageRefreshTargetSchema.safeParse(body);
  if (!target.success) return answer(400);
  const plan = await planWikiPageRefresh(requireWikiDatasetReader(), target.data, (error) => {
    // A full refresh replaces the scoped one, so this is a warning, not a failure.
    logWikiServerFailure({
      event: 'wiki_page_refresh_fallback',
      operation: 'plan_wiki_page_refresh',
      route: WIKI_PAGE_REFRESH_ROUTE_PATH,
      level: 'warning',
    }, error);
  });
  await purgeWikiPages(plan);
  return answer(204);
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
