'use client';

import { SearchResourceUnavailableError } from '@daoyuan/search/provider';
import type { ArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';
export type { ArtifactSearchProvider as WikiCatalogSearchProvider } from '@daoyuan/search/artifacts-provider';

import {
  getCatalogSearchProvider,
  resetCatalogSearchProvider,
  type CatalogSearchIdentity,
  type CatalogSearchResourceReader,
} from '@daoyuan/data/search';

import type { CatalogSearchSession } from './search-session';

export type {
  CatalogSearchIdentity,
} from '@daoyuan/data/search';

type SearchResourceSession = Pick<CatalogSearchSession, 'searchRevision' | 'token'>;

function locator(
  target: Parameters<CatalogSearchResourceReader>[0],
  token: string,
): string {
  const resource = target.kind === 'manifest'
    ? 'manifest'
    : `${target.scope}.${target.artifact}`;
  return `/api/v1/catalog/${target.version}/search/${resource}.${token}.json`;
}

function createBrowserResourceReader(token: string): CatalogSearchResourceReader {
  return async (target) => {
    const response = await fetch(locator(target, token), { credentials: 'omit' });
    if (response.status === 410) {
      throw new SearchResourceUnavailableError(
        'stale-resource',
        'Catalog search resources are no longer published',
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

/** The browser provider of the resources a page's search session names. */
export function getWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
  expectedKeys: readonly string[],
): ArtifactSearchProvider {
  return getCatalogSearchProvider({
    cacheNamespace: 'browser',
    identity,
    revision: session.searchRevision,
    expectedKeys,
    readResource: createBrowserResourceReader(session.token),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
): void {
  resetCatalogSearchProvider('browser', identity, session.searchRevision);
}
