import 'server-only';

import { cache } from 'react';

import {
  createMaterializedRegistryQuery,
  type MaterializedRegistryQuery,
} from './query';
import {
  loadWorkshopMaterializedRegistrySnapshot,
} from './read-runtime';
import type {
  MaterializedRegistrySnapshot,
} from './registry-reader';

export * from './read-runtime';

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
