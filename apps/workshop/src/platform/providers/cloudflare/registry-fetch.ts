import 'server-only';

import type { WorkshopRegistryFetch } from '@/platform/providers';

/**
 * Workers fetch rejects `force-cache`. Immutable Registry URLs are content
 * addressed, so their provider cache policy is carried by the object response.
 */
export const fetchWorkshopRegistryObject: WorkshopRegistryFetch = (
  input,
  init,
) => globalThis.fetch(input, init.cache === 'force-cache'
  ? { signal: init.signal }
  : init);
