import 'server-only';

import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { getDataCacheHandler } from 'vinext/shims/cache';

import type { WikiPageRefreshPlan } from '@/platform/catalog/page-refresh';
import { WIKI_ROOT_LAYOUT_CACHE_TAG } from '@/platform/catalog/page-refresh-target';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The cache tags of a refresh plan. A stored page carries its internal
 * pathname as a tag, which has the locale prefix the locale proxy rewrites
 * every page path to; a route handler's has none.
 */
export function wikiPageRefreshTags(plan: WikiPageRefreshPlan): string[] {
  if (plan.kind === 'all') return [WIKI_ROOT_LAYOUT_CACHE_TAG];
  const tags = new Set([...plan.routes, ...plan.tags]);
  for (const page of plan.pages) {
    for (const locale of SUPPORTED_LOCALES) tags.add(`/${locale}${page}`);
  }
  return [...tags];
}

/**
 * Purges the plan's stored responses and their edge copies in one awaited
 * Response Store call, so a rejected purge fails the refresh and its caller
 * retries.
 */
export function purgeWikiPages(plan: WikiPageRefreshPlan): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const tags = wikiPageRefreshTags(plan);
    if (tags.length === 0) return;
    yield* portStep(() => getDataCacheHandler().revalidateTag(tags, { expire: 0 }));
  }));
}
