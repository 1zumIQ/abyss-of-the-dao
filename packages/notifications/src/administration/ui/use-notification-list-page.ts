'use client';

import { parseAsInteger, useQueryState } from 'nuqs';
import { useCallback } from 'react';

/** Shallow replace: paging rewrites the current entry, so Back leaves the list rather than paging back. */
const pageParser = parseAsInteger.withDefault(1).withOptions({ history: 'replace', shallow: true });

type PageUpdate = number | ((current: number) => number);

/**
 * The notification list's zero-based page, kept in the URL as the one-based `page` so leaving the page and
 * returning keeps it. Values below the first page read and write as the first page.
 */
export function useNotificationListPage(): readonly [number, (next: PageUpdate) => void] {
  const [urlPage, setUrlPage] = useQueryState('page', pageParser);
  const page = Math.max(0, urlPage - 1);
  const setPage = useCallback((next: PageUpdate) => {
    void setUrlPage((current) => {
      const resolved = typeof next === 'function' ? next(Math.max(0, current - 1)) : next;
      return Math.max(0, resolved) + 1;
    });
  }, [setUrlPage]);
  return [page, setPage] as const;
}
