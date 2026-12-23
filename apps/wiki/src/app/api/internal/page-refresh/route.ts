import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { secretsEqual } from '@daoyuan/crypto/secret';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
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

/** The request does not carry this isolate's refresh token: the route answers as if it did not exist. */
class PageRefreshNotAuthorized extends Data.TaggedError('PageRefreshNotAuthorized') {}

/** The body is not JSON or names no valid refresh target. */
class PageRefreshTargetInvalid extends Data.TaggedError('PageRefreshTargetInvalid')<{ readonly cause: unknown }> {}

const refreshPages = Effect.fn('wiki.page-refresh')(function* (request: Request) {
  const presented = request.headers.get(WIKI_PAGE_REFRESH_TOKEN_HEADER);
  if (presented === null || !secretsEqual(presented, wikiPageRefreshToken())) return yield* new PageRefreshNotAuthorized();
  const body: unknown = yield* Effect.tryPromise({
    try: () => request.json(),
    catch: (cause) => new PageRefreshTargetInvalid({ cause }),
  });
  const target = wikiPageRefreshTargetSchema.safeParse(body);
  if (!target.success) return yield* new PageRefreshTargetInvalid({ cause: target.error });
  // Planning and purging are Promise code; a rejection is a defect the Worker entry reports.
  const plan = yield* Effect.promise(() => planWikiPageRefresh(requireWikiDatasetReader(), target.data, (error) => {
    // A full refresh replaces the scoped one, so an unreadable catalog is a warning; a bug is not.
    logWikiServerFailure({
      event: 'wiki_page_refresh_fallback',
      operation: 'plan_wiki_page_refresh',
      route: WIKI_PAGE_REFRESH_ROUTE_PATH,
    }, error, readFailureKind(error) === 'defect' ? 'error' : 'warning');
  })).pipe(withFailurePhase('wiki.page_refresh.plan'));
  yield* Effect.promise(() => purgeWikiPages(plan)).pipe(withFailurePhase('wiki.page_refresh.purge'));
});

/**
 * Purges the stored pages a catalog change makes stale. Only the Worker's
 * own `WikiPageRefresh` entrypoint reaches this route: it sends this
 * isolate's refresh token, and the Worker entry also answers public requests
 * under `/api/internal/` with a 404. A 204 means the purge completed, which
 * the catalog pointer records as refreshed; a failed plan or purge rejects,
 * so the pointer retries the refresh.
 */
export function POST(request: Request): Promise<Response> {
  return runPromise(refreshPages(request).pipe(
    Effect.map(() => answer(204)),
    Effect.catchTags({
      PageRefreshNotAuthorized: () => Effect.succeed(answer(404)),
      // Only this Worker version's pointer sends a target, so an invalid one is a bug.
      PageRefreshTargetInvalid: (error) => Effect.sync(() => {
        logWikiServerFailure({
          event: 'wiki_page_refresh_target_invalid',
          operation: 'plan_wiki_page_refresh',
          route: WIKI_PAGE_REFRESH_ROUTE_PATH,
        }, error);
        return answer(400);
      }),
    }),
  ));
}

export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
