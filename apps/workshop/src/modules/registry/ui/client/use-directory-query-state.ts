'use client';

import { useMemo } from 'react';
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
} {
  const [rawCursor, setRawCursor] = useQueryState('cursor', {
    ...QUERY_URL_OPTIONS,
    defaultValue: '',
    parse: (value) => value,
    serialize: (value) => value,
  });

  const cursor = useMemo(() => sanitizeCursor(rawCursor), [rawCursor]);

  return {
    cursor,
    setCursor: (next) => {
      void setRawCursor(next ?? '');
    },
  };
}

/**
 * Client-owned directory URL state. The server page renders only the default
 * projection (ISR-cacheable); every filter or pagination change updates the URL
 * shallowly and re-queries the browser registry session. Values that fail the
 * domain codecs fall back to the defaults instead of 404ing.
 */
export function useDirectoryQueryState(): {
  query: PublicDirectoryQuery;
  isDefault: boolean;
  setQuery: (query: string | null) => void;
  setType: (type: PackageListQueryScopeV1['type']) => void;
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
  const { cursor, setCursor } = useRegistryCursorState();

  const query = useMemo(() => sanitizeSearchQuery(rawQuery), [rawQuery]);
  const directoryQuery = useMemo<PublicDirectoryQuery>(() => (
    Object.freeze({ query, type, cursor, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE })
  ), [cursor, query, type]);

  return {
    query: directoryQuery,
    isDefault: query === null && type === 'all' && cursor === null,
    setQuery: (next) => {
      void setRawQuery(next ?? '');
    },
    setType: (next) => {
      void setTypeState(next);
    },
    setCursor,
  };
}
