import type { CatalogSearchAssets, CatalogSearchResourceLocator } from '@/shared/search/search-http';

/**
 * Search resources whose URL token is the search revision they carry: the
 * generated resources, located without publishing a Dataset. The route
 * behaviour above the locator is the one published Datasets get.
 */
export function createRevisionSearchResourceLocator(assets: CatalogSearchAssets): CatalogSearchResourceLocator {
  return async (version, token) => (
    await assets.loadSearchRevision(version) === `sha256:${token}` ? assets : 410
  );
}
