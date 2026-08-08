'use client';

import { useCallback, useRef } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import { preload } from 'swr';
import useSWRImmutable from 'swr/immutable';

import {
  requestWikiCatalogAssetData,
  requestWikiCatalogData,
  type WikiCatalogDataError,
  type WikiCatalogDataIdentity,
} from './http';

type IdentifiedWikiCatalogData = Readonly<{
  sourceVersion: VersionKey;
  generatedAt: string;
}>;

type WikiCatalogRequester = typeof requestWikiCatalogData;

function useWikiCatalogResourceData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  enabled: boolean,
  requestData: WikiCatalogRequester,
) {
  const {
    sourceVersion,
    generatedAt,
    revision,
  } = expectedIdentity;
  const fetcher = useCallback(
    (resourcePath: string) => requestData(
      resourcePath,
      decoder,
      { sourceVersion, generatedAt, revision },
    ),
    [decoder, generatedAt, requestData, revision, sourceVersion],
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

export function useWikiCatalogData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  enabled: boolean,
) {
  return useWikiCatalogResourceData(
    pathname,
    decoder,
    expectedIdentity,
    enabled,
    requestWikiCatalogData,
  );
}

export function useWikiCatalogAssetData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  enabled: boolean,
) {
  return useWikiCatalogResourceData(
    pathname,
    decoder,
    expectedIdentity,
    enabled,
    requestWikiCatalogAssetData,
  );
}
