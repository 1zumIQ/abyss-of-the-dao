import 'server-only';

import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';

import {
  getWikiCatalogSearchProviderCore,
  type CatalogSearchIdentity,
  type WikiCatalogSearchProvider,
  type WikiCatalogSearchResourceReader,
} from '@daoyuan/catalog-data/search/provider';

import type { CatalogSearchAssets } from './search-assets';

function createServerResourceReader(
  assets: CatalogSearchAssets,
  request?: Request,
): WikiCatalogSearchResourceReader {
  return async (target) => {
    if (target.kind === 'manifest') {
      return (await assets.loadManifest(target.version, request)).resource.bytes;
    }
    return (await assets.loadArtifact(
      target.version,
      target.scope,
      target.artifact,
      request,
    )).bytes;
  };
}

export function getServerWikiCatalogSearchProvider(
  assets: CatalogSearchAssets,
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
    readResource: createServerResourceReader(assets, request),
  });
}
