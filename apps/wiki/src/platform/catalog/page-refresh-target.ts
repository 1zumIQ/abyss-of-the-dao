import 'server-only';

import { wikiResourceRevisionSchema } from '@daoyuan/content/wiki-dataset';
import { z } from 'zod';

/**
 * What the catalog pointer asks the Wiki to refresh, shared by the pointer
 * Durable Object, the refresh entrypoint and the internal route. It imports
 * no rendering code, so the Worker entry's closure stays small.
 */

/** The internal route the refresh entrypoint dispatches to; public requests never reach it. */
export const WIKI_PAGE_REFRESH_ROUTE_PATH = '/api/internal/page-refresh';

/** Builtin character Modal and embed responses reference the entire published catalog. */
export const WIKI_CATALOG_PIN_CACHE_TAG = 'wiki:catalog-pin';
export const WIKI_ROOT_LAYOUT_CACHE_TAG = '_N_T_/layout';

/** Beyond this many unrefreshed transitions, a full refresh is cheaper than planning each. */
export const WIKI_PAGE_REFRESH_MAX_TRANSITIONS = 8;

const wikiCatalogTransitionSchema = z.object({
  previous: wikiResourceRevisionSchema,
  current: wikiResourceRevisionSchema,
});
export type WikiCatalogTransition = z.infer<typeof wikiCatalogTransitionSchema>;

/**
 * What to refresh: every stored response, or the pages the consecutive
 * catalog transitions change. One Worker sends it to itself, so it is a
 * plain schema rather than an Envelope.
 */
export const wikiPageRefreshTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({
    kind: z.literal('transitions'),
    transitions: z.array(wikiCatalogTransitionSchema).min(1).max(WIKI_PAGE_REFRESH_MAX_TRANSITIONS),
  }),
]);
export type WikiPageRefreshTarget = z.infer<typeof wikiPageRefreshTargetSchema>;

/** The header the refresh entrypoint authenticates its internal request with. */
export const WIKI_PAGE_REFRESH_TOKEN_HEADER = 'X-DaoYuan-Wiki-Page-Refresh';

const PAGE_REFRESH_TOKEN = Symbol.for('daoyuan.wiki.pageRefreshToken');

/**
 * A random value of this isolate. The refresh entrypoint dispatches its
 * request in the same isolate, so it can send it; a public request cannot
 * name it. It is kept on `globalThis` because the Worker entry and the
 * route may load this module in different module graphs.
 */
export function wikiPageRefreshToken(): string {
  const scope = globalThis as { [PAGE_REFRESH_TOKEN]?: string };
  scope[PAGE_REFRESH_TOKEN] ??= crypto.randomUUID();
  return scope[PAGE_REFRESH_TOKEN];
}
