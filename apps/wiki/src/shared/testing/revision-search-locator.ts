import { CATALOG_SEARCH_SCOPES, type CatalogSearchScope } from '@daoyuan/content/search/keys';
import type { CatalogSearchAssets, CatalogSearchResourceLocator } from '@/shared/search/search-http';

function catalogSearchScope(scope: string): CatalogSearchScope {
  const known = CATALOG_SEARCH_SCOPES.find((candidate) => candidate === scope);
  if (known === undefined) throw new Error(`Unexpected search scope ${scope}.`);
  return known;
}

/**
 * Search resources whose URL token is the search revision they carry: the
 * generated resources, located without publishing a Dataset. The route
 * behaviour above the locator is the one published Datasets get.
 */
export function createRevisionSearchResourceLocator(assets: CatalogSearchAssets): CatalogSearchResourceLocator {
  return async (version, token) => (
    token === undefined || await assets.loadSearchRevision(version) === `sha256:${token}` ? {
      loadManifest: (request) => assets.loadManifest(version, request),
      loadArtifact: (scope, kind, request, manifest) => assets.loadArtifact(
        version, catalogSearchScope(scope), kind, request, manifest,
      ),
    } : 410
  );
}
