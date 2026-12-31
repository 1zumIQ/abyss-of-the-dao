'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { useCallback, useMemo, useState } from 'react';
import useSWR from 'swr';

import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { WORKSHOP_LORE_DIRECTORY_PATH } from '@/shared/workshop/lore-directory';
import type { WorkshopLoreDirectory, WorkshopLoreList } from './lore-source';

const directoryOptions = { revalidateOnFocus: false, dedupingInterval: 60_000 };

/** Supply the list's original, unfiltered directory to the first entry in the same
 * SWR window. A restored list must not overwrite a directory an entry already loaded. */
export function useSeedWorkshopLoreDirectory({ source, groups }: WorkshopLoreList) {
  const searchSession = useCatalogSearchSession(WORKSHOP_SEARCH_SOURCE);
  useSWR<WorkshopLoreDirectory>(
    WORKSHOP_LORE_DIRECTORY_PATH,
    () => ({ source, groups, searchSession }),
    { ...directoryOptions, revalidateIfStale: false, revalidateOnReconnect: false },
  );
}

function fetchDirectory(path: string): Promise<WorkshopLoreDirectory> {
  return runPromise(Effect.gen(function* () {
    const response = yield* portStep(() => fetch(path));
    if (!response.ok) return yield* Effect.fail(new Error(`Workshop Lore directory answered ${response.status}`));
    const directory = (yield* portStep(() => response.json())) as WorkshopLoreDirectory;
    if (directory?.source?.kind !== 'workshop' || !Array.isArray(directory.groups)) {
      return yield* Effect.fail(new Error('Workshop Lore directory is not one'));
    }
    return directory;
  }));
}

/** The directory's state while it has none to show. */
export type WorkshopLoreDirectoryNotice = Readonly<{ state: 'loading' | 'error'; retry(): void }>;

/**
 * The Workshop Lore directory of a Workshop Lore entry page, which the
 * browser loads beside the stored entry. The last one loaded shows at once on
 * the next entry, and is loaded again there only when it is over a minute old:
 * its response is never stored, so each load is the whole directory. `refresh`
 * loads it again at once for a search session whose resources are gone, and
 * always supplies a new session object, as a refreshed page does.
 */
export function useWorkshopLoreDirectory(): Readonly<{
  directory: WorkshopLoreDirectory | undefined;
  notice: WorkshopLoreDirectoryNotice | null;
  refresh(): void;
}> {
  const { data, error, mutate } = useSWR<WorkshopLoreDirectory, unknown>(
    WORKSHOP_LORE_DIRECTORY_PATH,
    fetchDirectory,
    directoryOptions,
  );
  const [refreshes, setRefreshes] = useState(0);
  const refresh = useCallback(() => {
    fork(portStep(() => mutate()).pipe(
      // A failed load is the hook's `error`; the search then reports the refreshed session it gets.
      Effect.ignore,
      Effect.ensuring(Effect.sync(() => setRefreshes((count) => count + 1))),
    ));
  }, [mutate]);
  const retry = useCallback(() => {
    // A failed load is the hook's `error`, which the directory shows with this retry.
    fork(portStep(() => mutate()).pipe(Effect.ignore));
  }, [mutate]);
  const directory = useMemo(
    () => (data === undefined || refreshes === 0 ? data : { ...data, searchSession: data.searchSession && { ...data.searchSession } }),
    [data, refreshes],
  );
  const notice = useMemo<WorkshopLoreDirectoryNotice | null>(
    () => (data !== undefined ? null : { state: error === undefined ? 'loading' : 'error', retry }),
    [data, error, retry],
  );
  return { directory, notice, refresh };
}
