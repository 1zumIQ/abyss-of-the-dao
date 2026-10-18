'use client';

import { useCallback, useRef } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import { preload } from 'swr';
import useSWRImmutable from 'swr/immutable';

import {
  requestWikiCatalogData,
  type WikiCatalogDataError,
  type WikiCatalogDataIdentity,
} from './http';

type IdentifiedWikiCatalogData = Readonly<{
  sourceVersion: VersionKey;
  generatedAt: string;
}>;

export function useWikiCatalogData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  enabled: boolean,
) {
  const {
    sourceVersion,
    generatedAt,
    revision,
  } = expectedIdentity;
  const fetcher = useCallback(
    (resourcePath: string) => requestWikiCatalogData(
      resourcePath,
      decoder,
      { sourceVersion, generatedAt, revision },
    ),
    [decoder, generatedAt, revision, sourceVersion],
  );
  const {
    data,
    error,
    isLoading,
    isValidating,
    mutate,
  } = useSWRImmutable<Data, WikiCatalogDataError>(
    enabled ? pathname : null,
    fetcher,
  );
  const preloadedPathnameRef = useRef<string | null>(null);
  const preloadResource = useCallback(() => {
    if (
      data !== undefined
      || preloadedPathnameRef.current === pathname
    ) return;
    preloadedPathnameRef.current = pathname;

    void preload(pathname, fetcher).catch(() => undefined);
  }, [data, fetcher, pathname]);

  return {
    data,
    error,
    isLoading,
    isValidating,
    mutate,
    preload: preloadResource,
  };
}
