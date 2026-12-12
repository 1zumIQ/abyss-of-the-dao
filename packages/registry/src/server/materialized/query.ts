import 'server-only';

import {
  createPublicIndexQuery,
  type PublicIndexQuery,
} from '@daoyuan/registry/domain/public-index-query';

import type { MaterializedRegistrySnapshot } from './registry-reader';

export type MaterializedRegistryQuery = PublicIndexQuery;

export function createMaterializedRegistryQuery(
  snapshot: MaterializedRegistrySnapshot,
): MaterializedRegistryQuery {
  return createPublicIndexQuery(snapshot.index, snapshot.descriptor.contentBaseUrl);
}
