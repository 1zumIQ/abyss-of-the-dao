import 'server-only';

import { cache } from 'react';
import type { Route } from 'next';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { wikiCatalog } from '@/platform/catalog';
import { createShareLandingResolver, type ShareLandingResult as SharedShareLandingResult } from '@daoyuan/sharing/server/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { defaultShareStore } from './share-store';
import { findShownWorkshopEntry } from './workshop-entry';

const landing = createShareLandingResolver({
  store: defaultShareStore,
  catalog: wikiCatalog,
});

/** Adds what the Wiki shows a landing with; an entry it no longer shows has none. */
const withWikiNavigation = Effect.fn('wiki.share.landing')(function* (result: SharedShareLandingResult) {
  if (result.kind === 'invalid') return result;
  const navigation = {
    backgroundVersion: DEFAULT_VERSION_KEY,
    modalClosePath: `/${DEFAULT_VERSION_KEY}` as Route,
  };
  if (result.kind !== 'entry') return { ...result, ...navigation };
  const { entryKind, entryId } = result.shareLanding;
  const entry = yield* portStep(() => findShownWorkshopEntry(entryKind, entryId));
  return entry ? { ...result, ...navigation, entry } : { kind: 'invalid' as const };
});

export const resolveCachedShortShareLanding = cache((shareId: string) => runPromise(Effect.gen(function* () {
  return yield* withWikiNavigation(yield* portStep(() => landing.resolveShortShareLanding(shareId)));
})));

export const resolveCachedDirectShareLanding = cache((query: string) => runPromise(Effect.gen(function* () {
  return yield* withWikiNavigation(yield* portStep(() => landing.resolveDirectShareLanding(new URLSearchParams(query))));
})));

export type ShareLandingResult = Effect.Success<ReturnType<typeof withWikiNavigation>>;
export type ReadyShareLanding = Extract<ShareLandingResult, { kind: 'ready' }>;

export function searchParamsRecordToURLSearchParams(searchParams: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === 'undefined') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
      continue;
    }
    params.append(key, value);
  }
  return params;
}
