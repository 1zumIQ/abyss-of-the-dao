import 'server-only';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import {
  WikiDatasetUnavailableError,
  type WikiDatasetReadStore,
} from '@daoyuan/data/dataset-reader';

/**
 * The mutable pointer is cached briefly at the edge, so a publication is
 * seen within this many seconds once KV has propagated it.
 */
const POINTER_CACHE_TTL_SECONDS = 60;
/**
 * Immutable keys are content-derived, so a cached value is never wrong. KV
 * caches a missing key for the same time as a value, so this is also how long
 * one location can keep answering "missing" for a key written after it asked.
 */
const IMMUTABLE_CACHE_TTL_SECONDS = 3_600;

type WikiDatasetNamespace = Readonly<{
  get(key: string, options: Readonly<{ type: 'text'; cacheTtl?: number }>): Promise<string | null>;
}>;

async function namespace(key: string): Promise<WikiDatasetNamespace> {
  let binding: WikiDatasetNamespace | undefined;
  try {
    // Vinext executes its prerender server with Node's ESM loader. Keep the
    // Cloudflare-only scheme out of the eagerly loaded graph.
    ({ env: { WIKI_DATASETS: binding } } = await import('cloudflare:workers'));
  } catch (error) {
    throw new WikiDatasetUnavailableError('Wiki Datasets need the Workers runtime', { key, cause: error });
  }
  // A missing binding is never a reason to read the deployment's assets instead.
  if (binding === undefined) {
    throw new WikiDatasetUnavailableError('This Worker has no WIKI_DATASETS binding', { key });
  }
  return binding;
}

/** Reads the `WIKI_DATASETS` namespace of the running Worker. */
export function createWikiDatasetReadStore(): WikiDatasetReadStore {
  return Object.freeze({
    async getPointer() {
      const key = wikiDatasetKeys.current;
      return (await namespace(key)).get(key, { type: 'text', cacheTtl: POINTER_CACHE_TTL_SECONDS });
    },
    async getImmutable(key: string) {
      return (await namespace(key)).get(key, { type: 'text', cacheTtl: IMMUTABLE_CACHE_TTL_SECONDS });
    },
  });
}
