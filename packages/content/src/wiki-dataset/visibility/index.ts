'use client';

import * as Effect from 'effect/Effect';
import useSWR from 'swr';

import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * The answer is `no-store`, so every read reaches the Wiki Worker, and a link
 * that turns stale opens a 404 as it can between any two reads. A network
 * failure is retried twice, not for as long as the page stays open.
 */
const VISIBILITY_READS = { errorRetryCount: 2, revalidateOnFocus: false, dedupingInterval: 60_000 } as const;

/** Stored Wiki and Workshop pages reveal links only after the Wiki admits browsing. */
export function useWorkshopWikiVisibility(check = true): boolean {
  const { data, error } = useSWR<boolean, Error>(check ? WORKSHOP_WIKI_VISIBILITY_PATH : null, (path: string) => runPromise(
    portStep(() => fetch(path, { method: 'HEAD', cache: 'no-store', credentials: 'omit' })).pipe(
      Effect.map((response) => response.status === 204),
    ),
  ), VISIBILITY_READS);
  return check && error === undefined && data === true;
}
