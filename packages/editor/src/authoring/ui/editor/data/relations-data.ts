'use client';
import { translate } from '@daoyuan/i18n/core';
import { registryTargetSearchQuerySchemaV1 } from '@daoyuan/registry/domain/contracts';

import { messages } from '../relations/messages';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import * as Effect from 'effect/Effect';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import { shouldWithdrawWorkshopData, workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getDraftResolutionPreview,
  searchRegistryTargets,
} from '../../api/relations';
import { authoring } from '../../api/request';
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
        return yield* Effect.fail(workshopDataMismatch(
          translate(messages, 'en', "usedraftresolutionpreviewprojection.theDraftVersionForTheDependencyPreviewHasChanged"),
          authoring('get_resolution_preview'),
        ));
      }
      return preview;
    })),
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
    },
  );
  const error: unknown = state.error;
  return {
    ...state,
    error,
    data: shouldWithdrawWorkshopData(error) ? undefined : state.data,
  };
}

const SEARCH_DEBOUNCE = '280 millis';

export function useRegistryTargetSearch(query: string) {
  const normalizedQuery = useMemo(
    () => registryTargetSearchQuerySchemaV1.safeParse(query).data ?? '',
    [query],
  );
  const [debounced, setDebounced] = useState(normalizedQuery);
  useScopedEffect(() => {
    if (!normalizedQuery || normalizedQuery === debounced) return Effect.void;
    return Effect.sleep(SEARCH_DEBOUNCE).pipe(Effect.andThen(Effect.sync(() => setDebounced(normalizedQuery))));
  }, [normalizedQuery, debounced]);

  const ready = normalizedQuery !== '' && normalizedQuery === debounced;
  const state = useSWR(
    ready ? authoringDataKeys.registryTargetSearch(debounced) : null,
    () => searchRegistryTargets(debounced),
    { keepPreviousData: false },
  );
  const error: unknown = state.error;
  return {
    ...state,
    error,
    data: shouldWithdrawWorkshopData(error) ? undefined : state.data,
    normalizedQuery,
    isLoading: normalizedQuery !== '' && (!ready || state.isLoading),
  };
}
