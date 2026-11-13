import 'server-only';

import { cacheLife } from 'next/cache';
import { notFound } from 'next/navigation';

/**
 * Keeps the active request's response out of the response cache.
 *
 * vinext treats `cacheLife()` outside a "use cache" scope as the request's
 * cache life, and its page cache finalizer stores no render whose revalidate
 * is 0, including a 200 already streamed and a `notFound()` render. Segment
 * config cannot express this: under `dynamic = 'force-static'` vinext ignores
 * `connection()`, `headers()` and `unstable_noStore()`. This depends on
 * vinext behaviour; an upgrade re-verifies it (see the Wiki Datasets
 * paragraph of docs/architecture/wiki-cloudflare-runtime.md).
 */
export function withholdFromResponseCache(): void {
  cacheLife({ stale: 0, revalidate: 0, expire: 0 });
}

/**
 * A parameter outside a domain this deployment compiles (a version it does
 * not register, a Lore category that does not exist): a 404 that is never
 * stored, so junk paths do not fill the response cache. An unknown entry of a
 * known domain uses plain `notFound()`, which is stored with the route's
 * lifetime until a catalog change that publishes the entry purges it.
 */
export function notFoundOutsideRouteDomain(): never {
  withholdFromResponseCache();
  notFound();
}
