'use client';

import { useCallback, useMemo } from 'react';
import {
  parseAsStringLiteral,
  useQueryState,
} from 'nuqs';

import {
  DEFAULT_PACKAGE_LIST_PAGE_SIZE,
  packageListTypeFilterSchemaV1,
  registrySearchQuerySchemaV1,
  type PackageListQueryScopeV1,
} from '@/modules/registry/domain/contracts';
import {
  workshopPackageTagIdSchema,
  type WorkshopPackageTagId,
} from '@/modules/content/domain/package-tags';
import {
  DEFAULT_PUBLIC_DIRECTORY_SORT,
  publicDirectorySorts,
  type PublicDirectorySort,
} from '@/modules/registry/domain/directory-sort';
import type { PublicDirectoryQuery } from '@/modules/registry/domain/presentation';

const QUERY_URL_OPTIONS = Object.freeze({
  history: 'replace' as const,
  shallow: true,
});

function sanitizeSearchQuery(value: string): string | null {
  const parsed = registrySearchQuerySchemaV1.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Client-owned directory URL state. The server page renders only the default
 * projection (ISR-cacheable); every filter change updates the URL shallowly and
 * re-queries the browser registry session. Values that fail the domain codecs
 * fall back to the defaults instead of 404ing.
 *
 * The registry keyset cursor is deliberately absent: the directory renders one
 * virtualized collection that walks the snapshot's own cursor chain, so there is
 * no page position to deep-link to and every query starts at the first page.
 */
export function useDirectoryQueryState(): {
  query: PublicDirectoryQuery;
  setQuery: (query: string | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
  setTag: (tag: WorkshopPackageTagId | null) => void;
} {
  const [rawQuery, setRawQuery] = useQueryState('query', {
    ...QUERY_URL_OPTIONS,
    defaultValue: '',
    parse: (value) => value,
    serialize: (value) => value,
  });
  const [type, setTypeState] = useQueryState(
    'type',
    parseAsStringLiteral(packageListTypeFilterSchemaV1.options).withDefault('all'),
  );
  const [rawTag, setRawTag] = useQueryState('tag', {
    ...QUERY_URL_OPTIONS,
    defaultValue: '',
    parse: (value) => value,
    serialize: (value) => value,
  });

  const query = useMemo(() => sanitizeSearchQuery(rawQuery), [rawQuery]);
  const tag = useMemo(() => {
    const parsed = workshopPackageTagIdSchema.safeParse(rawTag);
    return parsed.success ? parsed.data : null;
  }, [rawTag]);
  const directoryQuery = useMemo<PublicDirectoryQuery>(() => (
    Object.freeze({ query, type, tag, cursor: null, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE })
  ), [query, tag, type]);

  const setQuery = useCallback((next: string | null) => {
    void setRawQuery(next ?? '');
  }, [setRawQuery]);
  const setType = useCallback((next: PackageListQueryScopeV1['type']) => {
    void setTypeState(next);
  }, [setTypeState]);
  const setTag = useCallback((next: WorkshopPackageTagId | null) => {
    void setRawTag(next ?? '');
  }, [setRawTag]);

  return {
    query: directoryQuery,
    setQuery,
    setType,
    setTag,
  };
}

/** Directory ordering is client presentation state, defaulting to random on first entry. */
export function useDirectorySortState(): {
  sort: PublicDirectorySort;
  setSort: (sort: PublicDirectorySort) => void;
} {
  const [sort, setSortState] = useQueryState(
    'sort',
    parseAsStringLiteral(publicDirectorySorts).withDefault(DEFAULT_PUBLIC_DIRECTORY_SORT),
  );
  const setSort = useCallback((next: PublicDirectorySort) => {
    void setSortState(next);
  }, [setSortState]);

  return { sort, setSort };
}
