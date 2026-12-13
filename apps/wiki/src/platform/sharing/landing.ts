import 'server-only';

import { cache } from 'react';
import type { Route } from 'next';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { formatWikiTitle, WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { wikiCatalog } from '@/platform/catalog';
import { createShareLandingResolver, type ShareLandingResult as SharedShareLandingResult } from '@daoyuan/sharing/server/landing';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { defaultShareStore } from './share-store';

const landing = createShareLandingResolver({
  store: defaultShareStore,
  catalog: wikiCatalog,
  site: { name: WIKI_SITE_NAME, formatTitle: formatWikiTitle },
});

function withWikiNavigation(result: SharedShareLandingResult) {
  if (result.kind === 'invalid') return result;
  return {
    ...result,
    backgroundVersion: DEFAULT_VERSION_KEY,
    modalClosePath: `/${DEFAULT_VERSION_KEY}` as Route,
  };
}

export const resolveCachedShortShareLanding = cache((shareId: string) => runPromise(Effect.gen(function* () {
  return withWikiNavigation((yield* portStep(() => landing.resolveShortShareLanding(shareId))));
})));

export const resolveCachedDirectShareLanding = cache((query: string) => runPromise(Effect.gen(function* () {
  return withWikiNavigation((yield* portStep(() => landing.resolveDirectShareLanding(new URLSearchParams(query)))));
})));

export type ShareLandingResult = ReturnType<typeof withWikiNavigation>;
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
