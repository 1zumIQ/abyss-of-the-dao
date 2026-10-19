import 'server-only';

import { cache } from 'react';

import {
  createMaterializedRegistryQuery,
  type MaterializedRegistryQuery,
} from './materialized-query';
import {
  loadWorkshopMaterializedRegistrySnapshot,
} from './materialized-read-runtime';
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
