'use client';

import { useCallback, useMemo } from 'react';
import {
  parseAsStringLiteral,
  useQueryState,
} from 'nuqs';

import {
  DEFAULT_PACKAGE_LIST_PAGE_SIZE,
  opaqueRegistryCursorSchemaV1,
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
  needsCompleteDirectory,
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

function sanitizeCursor(value: string): string | null {
  const parsed = opaqueRegistryCursorSchemaV1.safeParse(value === '' ? null : value);
  return parsed.success ? parsed.data : null;
}

/**
 * The registry keyset cursor lives in the URL so deep links and refresh keep
 * the page position. Invalid or oversized values fall back to the first page.
 */
export function useRegistryCursorState(): {
  cursor: string | null;
  setCursor: (cursor: string | null) => void;
  /** Drops the page position so a new filter scope never inherits a stale key. */
  clearCursor: () => void;
} {
  const [rawCursor, setRawCursor] = useQueryState('cursor', {
    ...QUERY_URL_OPTIONS,
    defaultValue: '',
    parse: (value) => value,
    serialize: (value) => value,
  });

  const cursor = useMemo(() => sanitizeCursor(rawCursor), [rawCursor]);
  const setCursor = useCallback((next: string | null) => {
    void setRawCursor(next ?? '', { history: 'push' });
  }, [setRawCursor]);
  const clearCursor = useCallback(() => {
    void setRawCursor('');
  }, [setRawCursor]);

  return {
    cursor,
    setCursor,
    clearCursor,
  };
}

/**
 * Client-owned directory URL state. The server page renders only the default
 * projection (ISR-cacheable); every filter or pagination change updates the URL
 * shallowly and re-queries the browser registry session. Values that fail the
 * domain codecs fall back to the defaults instead of 404ing. Changing the
 * query/type/tag scope clears the keyset cursor so a stale page position can never
 * outlive its filter scope (the Registry rejects scope/cursor mismatches).
 */
export function useDirectoryQueryState(): {
  query: PublicDirectoryQuery;
  isDefault: boolean;
  setQuery: (query: string | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
  setTag: (tag: WorkshopPackageTagId | null) => void;
  setCursor: (cursor: string | null) => void;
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
  const { cursor, setCursor, clearCursor } = useRegistryCursorState();

  const query = useMemo(() => sanitizeSearchQuery(rawQuery), [rawQuery]);
  const tag = useMemo(() => {
    const parsed = workshopPackageTagIdSchema.safeParse(rawTag);
    return parsed.success ? parsed.data : null;
  }, [rawTag]);
  const directoryQuery = useMemo<PublicDirectoryQuery>(() => (
    Object.freeze({ query, type, tag, cursor, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE })
  ), [cursor, query, tag, type]);

  const setQuery = useCallback((next: string | null) => {
    void setRawQuery(next ?? '');
    clearCursor();
  }, [clearCursor, setRawQuery]);
  const setType = useCallback((next: PackageListQueryScopeV1['type']) => {
    void setTypeState(next);
    clearCursor();
  }, [clearCursor, setTypeState]);
  const setTag = useCallback((next: WorkshopPackageTagId | null) => {
    void setRawTag(next ?? '');
    clearCursor();
  }, [clearCursor, setRawTag]);

  return {
    query: directoryQuery,
    isDefault: query === null && type === 'all' && tag === null && cursor === null,
    setQuery,
    setType,
    setTag,
    setCursor,
  };
}

/**
 * 目录排序同样是客户端展示状态,默认随机,因此首次进入不会永远最新优先。
 * 切到需要完整目录的排序时丢弃游标:只对当前游标之后的残页排名会把页内最高
 * 误读成目录最高。
 */
export function useDirectorySortState(): {
  sort: PublicDirectorySort;
  setSort: (sort: PublicDirectorySort) => void;
} {
  const [sort, setSortState] = useQueryState(
    'sort',
    parseAsStringLiteral(publicDirectorySorts).withDefault(DEFAULT_PUBLIC_DIRECTORY_SORT),
  );
  const { clearCursor } = useRegistryCursorState();
  const setSort = useCallback((next: PublicDirectorySort) => {
    if (needsCompleteDirectory(next)) clearCursor();
    void setSortState(next);
  }, [clearCursor, setSortState]);

  return { sort, setSort };
}
