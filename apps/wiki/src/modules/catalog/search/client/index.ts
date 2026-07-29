'use client';

export {
  getWikiCatalogSearchProvider,
  resetWikiCatalogSearchProvider,
  type CatalogSearchIdentity,
  type WikiCatalogSearchProvider,
} from './provider';
export {
  useCatalogSearch,
  type CatalogSearchState,
} from './use-catalog-search';
export { rankCatalogSearchItems } from './ranking';
