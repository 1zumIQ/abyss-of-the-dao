'use client';

import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import { SearchResourceUnavailableError } from '@daoyuan/search/provider';

import {
  getWikiCatalogSearchProviderCore,
  resetWikiCatalogSearchProviderCore,
  type CatalogSearchIdentity,
  type WikiCatalogSearchProvider,
  type WikiCatalogSearchResourceReader,
} from '@/modules/catalog/search/core/provider';

export type {
  CatalogSearchIdentity,
  WikiCatalogSearchProvider,
} from '@/modules/catalog/search/core/provider';

function locator(
  target: Parameters<WikiCatalogSearchResourceReader>[0],
  revision: `sha256:${string}`,
): string {
  const resource = target.kind === 'manifest'
    ? 'manifest'
    : `${target.scope}.${target.artifact}`;
  return `/api/v1/catalog/${target.version}/search/${resource}.${revision.slice('sha256:'.length)}.json`;
}

function createBrowserResourceReader(
  revision: `sha256:${string}`,
): WikiCatalogSearchResourceReader {
  return async (target) => {
    const response = await fetch(locator(target, revision), { credentials: 'omit' });
    if (response.status === 410) {
      throw new SearchResourceUnavailableError(
        'stale-resource',
        'Catalog search resources belong to another deployment',
      );
    }
    if (!response.ok) {
      throw new SearchResourceUnavailableError(
        'provider-failed',
        `Catalog search resource request failed (${response.status})`,
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };
}

export function getWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
): WikiCatalogSearchProvider {
  const revision = catalogSearchRevisions[identity.sourceVersion];
  return getWikiCatalogSearchProviderCore({
    cacheNamespace: 'browser',
    identity,
    expectedKeys,
    revision,
    readResource: createBrowserResourceReader(revision),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
): void {
  resetWikiCatalogSearchProviderCore(
    'browser',
    identity,
    catalogSearchRevisions[identity.sourceVersion],
  );
}
