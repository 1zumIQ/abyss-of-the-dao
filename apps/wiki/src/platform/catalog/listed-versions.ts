import 'server-only';

import { PUBLISHED_VERSION_KEYS, type VersionKey } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import type { PinnedWikiCatalog } from '@daoyuan/data/dataset-reader';

/**
 * The "registered and published" rule over one catalog: the versions this
 * deployment registers whose builtin Dataset the catalog lists, in
 * registration order. Catalog Datasets the deployment does not register are
 * ignored. See "Dataset and content contracts" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */
export function listedVersionKeys(catalog: Pick<PinnedWikiCatalog, 'datasets'>): readonly VersionKey[] {
  const listed = new Set(catalog.datasets.map(({ datasetId }) => datasetId));
  return PUBLISHED_VERSION_KEYS.filter((version) => listed.has(builtinWikiDatasetId(version)));
}
