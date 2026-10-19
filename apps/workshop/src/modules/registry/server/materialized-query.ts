import 'server-only';

import {
  createPublicIndexQuery,
  materializedExactReleaseSchemaV1,
  materializedPackageDetailSchemaV1,
  materializedReleaseHistorySchemaV1,
  materializedReleaseHistoryItemSchemaV1,
  type MaterializedExactReleaseV1,
  type MaterializedPackageDetailV1,
  type MaterializedReleaseHistoryV1,
  type PublicIndexQuery,
} from '@/modules/registry/domain';

import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

export {
  materializedExactReleaseSchemaV1,
  materializedPackageDetailSchemaV1,
  materializedReleaseHistorySchemaV1,
  materializedReleaseHistoryItemSchemaV1,
};
export type {
  MaterializedExactReleaseV1,
  MaterializedPackageDetailV1,
  MaterializedReleaseHistoryV1,
};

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
