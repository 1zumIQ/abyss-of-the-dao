'use client';
import { translate } from '@daoyuan/i18n/core';


import { messages } from '@/modules/authoring/ui/editor/relations/messages';


import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';

import { shouldWithdrawWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';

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
    async () => {
      const preview = await getDraftResolutionPreview(draftId);
      if (preview.revision !== revision) {
        throw new WorkshopDataError(
          'decode',
          translate(messages, 'en', "usedraftresolutionpreviewprojection.theDraftVersionForTheDependencyPreviewHasChanged"),
          200,
        );
      }
      return preview;
    },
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

function useDebouncedSearchQuery(query: string): string {
  const normalized = useMemo(
    () => query.normalize('NFC').trim(),
    [query],
  );
  const [debounced, setDebounced] = useState(normalized);
  useEffect(() => {
    if (normalized.length < 2) return undefined;
    const timeout = window.setTimeout(() => setDebounced(normalized), 280);
    return () => window.clearTimeout(timeout);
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
