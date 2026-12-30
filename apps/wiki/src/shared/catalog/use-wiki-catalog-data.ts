'use client';

import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { useCallback, useRef } from 'react';
import type { VersionKey } from '@daoyuan/content/versioning';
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
}>;

export function useWikiCatalogData<Data extends IdentifiedWikiCatalogData>(
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
  enabled: boolean,
) {
  const {
    sourceVersion,
    revision,
  } = expectedIdentity;
  const fetcher = useCallback(
    (resourcePath: string) => requestWikiCatalogData(
      resourcePath,
      decoder,
      { sourceVersion, revision },
    ),
    [decoder, revision, sourceVersion],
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

    // A preload only warms the cache; the read that needs the resource fetches
    // it again and shows its failure.
    fork(portStep(() => preload(pathname, fetcher)).pipe(Effect.ignore));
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
