'use client';

import { useCallback, useState } from 'react';

export type EntryBrowserFilters<Type extends string> = Readonly<{ type: 'all' | Type; query: string }>;

const MAX_REMEMBERED_DRAFTS = 16;
const rememberedFilters = new Map<string, EntryBrowserFilters<string>>();

/**
 * The entry browser's type filter and search survive switching editor sections and returning, for the life
 * of the page. They are per draft and never persisted: a reload starts unfiltered. Section links are plain
 * routes without a query, so URL state would not carry them back.
 */
export function useEntryBrowserFilters<Type extends string>(draftId: string): readonly [
  EntryBrowserFilters<Type>,
  (next: EntryBrowserFilters<Type>) => void,
] {
  const [filters, setFilters] = useState<EntryBrowserFilters<Type>>(() => (
    (rememberedFilters.get(draftId) as EntryBrowserFilters<Type> | undefined) ?? { type: 'all', query: '' }
  ));
  const update = useCallback((next: EntryBrowserFilters<Type>) => {
    setFilters(next);
    rememberedFilters.delete(draftId);
    if (next.type === 'all' && next.query === '') return;
    rememberedFilters.set(draftId, next);
    if (rememberedFilters.size > MAX_REMEMBERED_DRAFTS) {
      rememberedFilters.delete(rememberedFilters.keys().next().value as string);
    }
  }, [draftId]);
  return [filters, update] as const;
}

/** Forgets every remembered filter, as a page reload does. */
export function forgetEntryBrowserFilters(): void {
  rememberedFilters.clear();
}
