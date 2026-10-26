import 'server-only';

import type { WorkshopMaterializedRegistryFetch } from '@daoyuan/registry/server/materialized/read-runtime';

/**
 * Workers fetch rejects `force-cache`. Immutable Registry URLs are content
 * addressed, so their provider cache policy is carried by the object response.
 */
export const fetchWorkshopRegistryObject: WorkshopMaterializedRegistryFetch = (
  input,
  init,
) => globalThis.fetch(input, init.cache === 'force-cache'
  ? { signal: init.signal }
  : init);
