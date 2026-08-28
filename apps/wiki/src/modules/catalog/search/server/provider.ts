import 'server-only';

import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';

import {
  getWikiCatalogSearchProviderCore,
  resetWikiCatalogSearchProviderCore,
  type CatalogSearchIdentity,
  type WikiCatalogSearchProvider,
  type WikiCatalogSearchResourceReader,
} from '@/modules/catalog/search/core/provider';

function createServerResourceReader(
  request?: Request,
): WikiCatalogSearchResourceReader {
  return async (target) => {
    if (target.kind === 'manifest') {
      return (await loadCatalogSearchManifest(target.version, request)).resource.bytes;
    }
    return (await loadCatalogSearchArtifact(
      target.version,
      target.scope,
      target.artifact,
      request,
    )).bytes;
  };
}

export function getServerWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
  expectedKeys: readonly string[],
  request?: Request,
): WikiCatalogSearchProvider {
  const revision = catalogSearchRevisions[identity.sourceVersion];
  return getWikiCatalogSearchProviderCore({
    cacheNamespace: 'server',
    identity,
    expectedKeys,
    revision,
    readResource: createServerResourceReader(request),
  });
}

export function resetServerWikiCatalogSearchProvider(
  identity: CatalogSearchIdentity,
): void {
  resetWikiCatalogSearchProviderCore(
    'server',
    identity,
    catalogSearchRevisions[identity.sourceVersion],
  );
}
