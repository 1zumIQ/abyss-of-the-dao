'use client';
import { translate } from '@daoyuan/i18n/core';


import { messages } from '../relations/messages';


import { useMemo, useState } from 'react';
import useSWR from 'swr';
import * as Effect from 'effect/Effect';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import { shouldWithdrawWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getDraftResolutionPreview,
  searchRegistryTargets,
} from '../../api/relations';
import { authoringDataKeys } from '../../data-keys';

export function useDraftResolutionPreviewProjection(
  draftId: string,
  revision: number | null,
) {

  const state = useSWR(
    revision === null
      ? null
      : authoringDataKeys.draftResolutionPreview(draftId, revision),
    () => runPromise(Effect.gen(function* () {
      const preview = yield* awaitPort(getDraftResolutionPreview(draftId));
      if (preview.revision !== revision) {
        throw new WorkshopDataError(
          'decode',
          translate(messages, 'en', "usedraftresolutionpreviewprojection.theDraftVersionForTheDependencyPreviewHasChanged"),
          200,
        );
      }
      return preview;
    })),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  );
  return {
    ...state,
    data: shouldWithdrawWorkshopData(state.error) ? undefined : state.data,
  };
}

const SEARCH_DEBOUNCE = '280 millis';

function useDebouncedSearchQuery(query: string): string {
  const normalized = useMemo(
    () => query.normalize('NFC').trim(),
    [query],
  );
  const [debounced, setDebounced] = useState(normalized);
  useScopedEffect(() => {
    if (normalized.length < 2) return Effect.void;
    return Effect.sleep(SEARCH_DEBOUNCE).pipe(Effect.andThen(Effect.sync(() => setDebounced(normalized))));
  }, [normalized]);
  return normalized.length >= 2 && debounced === normalized ? debounced : '';
}

export function useRegistryTargetSearch(query: string) {
  const debounced = useDebouncedSearchQuery(query);
  const state = useSWR(
    debounced.length >= 2
      ? authoringDataKeys.registryTargetSearch(debounced)
      : null,
    () => searchRegistryTargets(debounced),
    { keepPreviousData: false },
  );
  return {
    ...state,
    data: shouldWithdrawWorkshopData(state.error) ? undefined : state.data,
    normalizedQuery: debounced,
  };
}
