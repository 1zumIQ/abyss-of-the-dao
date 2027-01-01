'use client';
import { registryTargetSearchQuerySchemaV1 } from '@daoyuan/registry/domain/contracts';

import { useMemo, useState } from 'react';
import useSWR from 'swr';
import * as Effect from 'effect/Effect';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import { shouldWithdrawWorkshopData } from '@daoyuan/workshop-client/data';

import {
  getDraftResolutionPreview,
  searchRegistryTargets,
} from '../../api/relations';
import { authoringDataKeys } from '../../data-keys';
import { useDraftView } from './draft-view';

export function useDraftResolutionPreviewProjection(draftId: string, revision: number | null) {
  return useDraftView(
    'get_resolution_preview',
    revision,
    (saved) => authoringDataKeys.draftResolutionPreview(draftId, saved),
    () => getDraftResolutionPreview(draftId),
  );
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
