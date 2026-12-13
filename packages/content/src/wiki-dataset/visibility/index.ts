'use client';

import * as Effect from 'effect/Effect';
import useSWR from 'swr';

import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Stored Wiki and Workshop pages reveal links only after the Wiki admits browsing. */
export function useWorkshopWikiVisibility(check = true): boolean {
  const { data, error } = useSWR<boolean, Error>(check ? WORKSHOP_WIKI_VISIBILITY_PATH : null, (path: string) => runPromise(
    portStep(() => fetch(path, { method: 'HEAD', cache: 'no-store', credentials: 'omit' })).pipe(
      Effect.map((response) => response.status === 204),
    ),
  ));
  return check && error === undefined && data === true;
}
