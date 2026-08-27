import 'server-only';

import { cache } from 'react';

import {
  createMaterializedRegistryQuery,
  type MaterializedRegistryQuery,
} from './materialized-query';
import {
  getWorkshopMaterializedRegistryRuntime,
  loadWorkshopMaterializedRegistrySnapshot,
} from './materialized-read-runtime';
import {
  loadMaterializedReleaseDocumentProjection,
  type MaterializedReleaseDocumentProjectionV1,
} from './materialized-release-document';
import type {
  MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

export * from './materialized-read-runtime';

export type WorkshopMaterializedRegistryContext = Readonly<{
  snapshot: MaterializedRegistrySnapshot;
  query: MaterializedRegistryQuery;
}>;

/** One request-owned generation shared by the composite public Registry pages. */
export const loadWorkshopMaterializedRegistryContext = cache(
  async (): Promise<WorkshopMaterializedRegistryContext> => {
    const snapshot = await loadWorkshopMaterializedRegistrySnapshot();
    return Object.freeze({
      snapshot,
      query: createMaterializedRegistryQuery(snapshot),
    });
  },
);

/** Lazy public sections share both the request generation and one document read. */
export const loadWorkshopMaterializedReleaseDocument = cache(async (
  packageId: string,
  version: string,
): Promise<MaterializedReleaseDocumentProjectionV1> => {
  const context = await loadWorkshopMaterializedRegistryContext();
  return loadMaterializedReleaseDocumentProjection(
    context.snapshot,
    packageId,
    version,
    getWorkshopMaterializedRegistryRuntime().fetchReleaseDocumentBytes,
  );
});
