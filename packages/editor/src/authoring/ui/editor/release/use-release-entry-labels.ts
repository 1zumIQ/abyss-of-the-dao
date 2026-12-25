'use client';
import { useMemo } from 'react';
import useSWR from 'swr';

import { getEntryList } from '../../api/entries';
import { authoringDataKeys } from '../../data-keys';
import { entryListLabel } from '../entries/entry-collection';

const NO_LABELS: ReadonlyMap<string, string> = new Map();

/**
 * Entry names for the change list. The draft diff carries entry IDs only, so the
 * list reads the draft's entry summaries once per revision, and only when the
 * diff has entry changes. Removed entries and a failed read fall back to the ID.
 */
export function useReleaseEntryLabels(
  draftId: string,
  revision: number | null,
  enabled: boolean,
): ReadonlyMap<string, string> {
  const { data } = useSWR(
    enabled && revision !== null ? authoringDataKeys.releaseEntryLabels(draftId, revision) : null,
    () => getEntryList(draftId),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  return useMemo(
    () => (data?.revision === revision
      ? new Map(data.entries.map((entry) => [entry.entryId, entryListLabel(entry)]))
      : NO_LABELS),
    [data, revision],
  );
}
