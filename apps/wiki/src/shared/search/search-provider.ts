'use client';

import { SearchResourceUnavailableError } from '@daoyuan/search/provider';
import {
  decodeSearchArtifactResources,
  getArtifactSearchProvider,
  resetArtifactSearchProvider,
  type ArtifactSearchProvider,
} from '@daoyuan/search/artifacts-provider';
export type { ArtifactSearchProvider as WikiCatalogSearchProvider } from '@daoyuan/search/artifacts-provider';

import type { CatalogSearchSession } from './search-session';
import {
  catalogSearchPolicyOf,
  catalogSearchResourcePath,
  type CatalogSearchIdentity,
} from './search-source';

export type { CatalogSearchIdentity } from './search-source';

type SearchResourceSession = Pick<CatalogSearchSession, 'searchRevision' | 'token'>;

function createBrowserResourceReader(
  identity: CatalogSearchIdentity,
  token: string,
) {
  return async (kind: 'manifest' | 'orama' | 'legacy', scope: string) => {
    const resource = kind === 'manifest' ? kind : `${scope}.${kind}` as const;
    const response = await fetch(catalogSearchResourcePath(identity.sourceVersion, resource, token), { credentials: 'omit' });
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
  const policy = catalogSearchPolicyOf(identity.sourceVersion);
  return getArtifactSearchProvider({
    cacheNamespace: 'browser',
    identity,
    revision: session.searchRevision,
    expectedKeys,
    policy,
    resources: decodeSearchArtifactResources(
      identity, policy, createBrowserResourceReader(identity, session.token),
    ),
  });
}

export function resetWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  session: SearchResourceSession,
): void {
  resetArtifactSearchProvider('browser', identity, session.searchRevision);
}
