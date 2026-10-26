'use client';

import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { SearchResourceUnavailableError } from '@daoyuan/search/provider';
import type { ArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';
export type { ArtifactSearchProvider as WikiCatalogSearchProvider } from '@daoyuan/search/artifacts-provider';

import {
  getCatalogSearchProvider,
  resetCatalogSearchProvider,
  type CatalogSearchIdentity,
  type CatalogSearchResourceReader,
} from '@daoyuan/data/search';

export type {
  CatalogSearchIdentity,
} from '@daoyuan/data/search';

function locator(
  target: Parameters<CatalogSearchResourceReader>[0],
  revision: `sha256:${string}`,
): string {
  const resource = target.kind === 'manifest'
    ? 'manifest'
    : `${target.scope}.${target.artifact}`;
  return `/api/v1/catalog/${target.version}/search/${resource}.${revision.slice('sha256:'.length)}.json`;
}

function createBrowserResourceReader(
  revision: `sha256:${string}`,
): CatalogSearchResourceReader {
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
): ArtifactSearchProvider {
  const revision = catalogSearchRevisions[identity.sourceVersion];
  return getCatalogSearchProvider({
    cacheNamespace: 'browser',
    identity,
    expectedKeys,
    readResource: createBrowserResourceReader(revision),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
): void {
  resetCatalogSearchProvider(
    'browser',
    identity,
  );
}
