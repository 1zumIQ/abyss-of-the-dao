'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import useSWRImmutable from 'swr/immutable';

import type { WikiCatalogDataKey } from '@/modules/catalog/client-data/domain';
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
  key: WikiCatalogDataKey | null,
  pathname: string,
  decoder: VersionedEnvelopeDecoder<Data>,
  expectedIdentity: WikiCatalogDataIdentity,
) {
  return useSWRImmutable<Data, WikiCatalogDataError>(
    key,
    () => requestWikiCatalogData(pathname, decoder, expectedIdentity),
  );
}
