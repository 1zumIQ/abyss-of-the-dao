import 'server-only';

import {
  createPublicIndexQuery,
  type PublicIndexQuery,
} from '@/modules/registry/domain';

import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

export type MaterializedRegistryQuery = PublicIndexQuery;

/** Server ownership is limited to selecting one already verified snapshot. */
export function createMaterializedRegistryQuery(
  snapshot: MaterializedRegistrySnapshot,
): MaterializedRegistryQuery {
  return createPublicIndexQuery(
    snapshot.index,
    snapshot.descriptor.contentBaseUrl,
  );
}
