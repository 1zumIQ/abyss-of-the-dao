import 'server-only';

import {
  createPublicIndexQuery,
  type PublicIndexQuery,
} from '@daoyuan/registry/domain/public-index-query';

import type { MaterializedRegistrySnapshot } from './registry-reader';

export type MaterializedRegistryQuery = PublicIndexQuery;

// The reader returns one frozen object per verified generation, so object
// identity names the snapshot; the isolate keeps only the current one's query.
let current: Readonly<{
  snapshot: MaterializedRegistrySnapshot;
  query: MaterializedRegistryQuery;
}> | undefined;

/**
 * Server ownership is limited to selecting one already verified snapshot. Its
 * lookup maps are built once per snapshot rather than once per request.
 */
export function createMaterializedRegistryQuery(
  snapshot: MaterializedRegistrySnapshot,
): MaterializedRegistryQuery {
  if (current?.snapshot !== snapshot) {
    current = {
      snapshot,
      query: createPublicIndexQuery(
        snapshot.index,
        snapshot.descriptor.contentBaseUrl,
      ),
    };
  }
  return current.query;
}
