import 'server-only';

import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';
import { getDataCacheHandler } from 'vinext/shims/cache';

import type { WikiPageRefreshPlan } from '@/platform/catalog/page-refresh';

/**
 * Every stored response carries the root layout's implicit tag, so purging it
 * is the full refresh.
 */
const EVERY_STORED_RESPONSE_TAG = '_N_T_/layout';

/**
 * The cache tags of a refresh plan. A stored page carries its internal
 * pathname as a tag, which has the locale prefix the locale proxy rewrites
 * every page path to; a route handler's has none.
 */
export function wikiPageRefreshTags(plan: WikiPageRefreshPlan): string[] {
  if (plan.kind === 'all') return [EVERY_STORED_RESPONSE_TAG];
  const tags = new Set(plan.routes);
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
export async function purgeWikiPages(plan: WikiPageRefreshPlan): Promise<void> {
  const tags = wikiPageRefreshTags(plan);
  if (tags.length === 0) return;
  await getDataCacheHandler().revalidateTag(tags, { expire: 0 });
}
