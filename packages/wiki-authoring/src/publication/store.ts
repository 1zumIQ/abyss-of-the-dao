import 'server-only';

import type { WikiDatasetKeyMetadata } from '@daoyuan/content/wiki-dataset';

export type WikiDatasetStoreKey = Readonly<{
  name: string;
  /** Key metadata as stored; decoded by its reader. */
  metadata?: unknown;
}>;

/**
 * The Workers KV operations publication needs. The Workshop binds its
 * namespace; tests bind memory.
 */
export type WikiDatasetStore = Readonly<{
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options: Readonly<{ metadata: WikiDatasetKeyMetadata }>,
  ): Promise<void>;
  list(options: Readonly<{ prefix: string; cursor?: string }>): Promise<Readonly<{
    keys: readonly WikiDatasetStoreKey[];
    /** Present while more keys remain. */
    cursor?: string;
  }>>;
  delete(key: string): Promise<void>;
}>;
