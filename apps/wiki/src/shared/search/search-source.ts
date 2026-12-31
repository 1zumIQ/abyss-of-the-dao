import { type CatalogSearchScope, WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/search/keys';
import { catalogSearchArtifactPolicy } from '@daoyuan/content/search';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import type { SearchArtifactIdentity } from '@daoyuan/search/artifacts-provider';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';

/**
 * Whose search resources a page searches, named as the `sourceVersion` the
 * resources carry: a builtin Dataset's name its version key, which keeps the
 * bytes they were published with, and the catalog's one Workshop search
 * names `WORKSHOP_SEARCH_SOURCE`. It identifies a page's search session and
 * keys its browser providers.
 */
export type CatalogSearchSource = ConcreteVersionKey | typeof WORKSHOP_SEARCH_SOURCE;

export type CatalogSearchIdentity = SearchArtifactIdentity<CatalogSearchSource, CatalogSearchScope>;

/** The content admission of a source's resources. */
export function catalogSearchPolicyOf(source: CatalogSearchSource): SearchArtifactPolicy {
  return source === WORKSHOP_SEARCH_SOURCE ? workshopSearchArtifactPolicy : catalogSearchArtifactPolicy;
}

/** A lookup hint for artifact requests. The URL digest alone determines the response bytes. */
export const SEARCH_DATASET_HEADER = 'X-Wiki-Search-Dataset';

/** Builtin artifacts use their exact SHA-256. Manifests and Workshop resources use the session token. */
export function catalogSearchResourcePath(source: CatalogSearchSource, resource: string, token: string): string {
  return source === WORKSHOP_SEARCH_SOURCE
    ? `/api/v1/workshop-search/${resource}.${token}.json`
    : `/api/v1/catalog/${source}/search/${resource}.${token}.json`;
}
