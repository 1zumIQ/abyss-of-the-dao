import { catalogSearchArtifactPolicy, type CatalogSearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import { workshopWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_WIKI_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import type { SearchArtifactIdentity } from '@daoyuan/search/artifacts-provider';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';

/** A Workshop Dataset's ID, which its search resources carry as their source. */
export type WorkshopSearchSource = `${typeof WORKSHOP_WIKI_ID_PREFIX}${string}`;

/**
 * Whose search resources a page searches, named as the `sourceVersion` the
 * resources carry: a builtin Dataset's name its version key, which keeps the
 * bytes they were published with, and a Workshop Dataset's name its Dataset
 * ID. It identifies a page's search session and keys its browser providers.
 */
export type CatalogSearchSource = ConcreteVersionKey | WorkshopSearchSource;

export type CatalogSearchIdentity = SearchArtifactIdentity<CatalogSearchSource, CatalogSearchScope>;

export function isWorkshopSearchSource(source: string): source is WorkshopSearchSource {
  return source.startsWith(WORKSHOP_WIKI_ID_PREFIX);
}

/** The search source of a Workshop package's Dataset. */
export function workshopSearchSource(packageId: string): WorkshopSearchSource {
  return workshopWikiDatasetId(packageId) as WorkshopSearchSource;
}

/** The content admission of a source's resources. */
export function catalogSearchPolicyOf(source: CatalogSearchSource): SearchArtifactPolicy {
  return isWorkshopSearchSource(source) ? workshopSearchArtifactPolicy : catalogSearchArtifactPolicy;
}

/**
 * The Wiki path of one search resource, `manifest` or `<scope>.<orama|legacy>`,
 * named by a session token. A Workshop token alone names its Dataset, so its
 * path carries no Dataset segment.
 */
export function catalogSearchResourcePath(source: CatalogSearchSource, resource: string, token: string): string {
  return isWorkshopSearchSource(source)
    ? `/api/v1/packages/search/${resource}.${token}.json`
    : `/api/v1/catalog/${source}/search/${resource}.${token}.json`;
}
