import 'server-only';

import {
  createPublicIndexQuery,
  materializedExactReleasePageSchemaV1,
  materializedExactReleaseSchemaV1,
  materializedLatestPackagePageSchemaV1,
  materializedPackageDetailSchemaV1,
  materializedPackageSummarySchemaV1,
  materializedPublisherPageSchemaV1,
  materializedReleaseHistorySchemaV1,
  materializedReleaseHistoryItemSchemaV1,
  type MaterializedExactReleasePageV1,
  type MaterializedExactReleaseV1,
  type MaterializedLatestPackagePageV1,
  type MaterializedPackageDetailV1,
  type MaterializedPackageSummaryV1,
  type MaterializedPublisherPageV1,
  type MaterializedReleaseHistoryV1,
  type PublicIndexQuery,
} from '@/modules/registry/domain';

import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

export {
  materializedExactReleasePageSchemaV1,
  materializedExactReleaseSchemaV1,
  materializedLatestPackagePageSchemaV1,
  materializedPackageDetailSchemaV1,
  materializedPackageSummarySchemaV1,
  materializedPublisherPageSchemaV1,
  materializedReleaseHistorySchemaV1,
  materializedReleaseHistoryItemSchemaV1,
};
export type {
  MaterializedExactReleasePageV1,
  MaterializedExactReleaseV1,
  MaterializedLatestPackagePageV1,
  MaterializedPackageDetailV1,
  MaterializedPackageSummaryV1,
  MaterializedPublisherPageV1,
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
