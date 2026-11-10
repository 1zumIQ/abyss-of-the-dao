import 'server-only';

import type { WikiDatasetReadStore } from '@daoyuan/data/dataset-reader';

/**
 * Wiki Datasets are read from Workers KV only; Vercel is not a target. The
 * provider alias needs this module, which fails as soon as `kv` is selected.
 */
export function createWikiDatasetReadStore(_options: unknown): WikiDatasetReadStore {
  throw new Error('DAOYUAN_WIKI_DATASET_SOURCE=kv requires the Cloudflare provider; Vercel has no Wiki Dataset reader');
}
