'use client';

import { SearchResourceUnavailableError } from '@daoyuan/search/provider';
import {
  getArtifactSearchProvider,
  resetArtifactSearchProvider,
  type ArtifactSearchProvider,
  type SearchArtifactResourceReader,
} from '@daoyuan/search/artifacts-provider';
export type { ArtifactSearchProvider as WikiCatalogSearchProvider } from '@daoyuan/search/artifacts-provider';

import type { CatalogSearchSession } from './search-session';
import {
  catalogSearchPolicyOf,
  catalogSearchResourcePath,
  type CatalogSearchIdentity,
  type CatalogSearchSource,
} from './search-source';

export type { CatalogSearchIdentity } from './search-source';

type SearchResourceSession = Pick<CatalogSearchSession, 'searchRevision' | 'token'>;

function createBrowserResourceReader(
  source: CatalogSearchSource,
  token: string,
): SearchArtifactResourceReader<CatalogSearchSource> {
  return async (target) => {
    const resource = target.kind === 'manifest' ? 'manifest' : `${target.scope}.${target.artifact}`;
    const response = await fetch(catalogSearchResourcePath(source, resource, token), { credentials: 'omit' });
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
  return getArtifactSearchProvider({
    cacheNamespace: 'browser',
    identity,
    revision: session.searchRevision,
    expectedKeys,
    readResource: createBrowserResourceReader(identity.sourceVersion, session.token),
    policy: catalogSearchPolicyOf(identity.sourceVersion),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
): void {
  resetArtifactSearchProvider('browser', identity, session.searchRevision);
}
