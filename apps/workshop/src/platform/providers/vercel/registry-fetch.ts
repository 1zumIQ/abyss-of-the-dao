import 'server-only';

import type { WorkshopRegistryFetch } from '@/platform/providers';

/** Preserve Next.js persistent fetch-cache semantics for immutable Registry objects. */
export const fetchWorkshopRegistryObject: WorkshopRegistryFetch = (
  input,
  init,
) => globalThis.fetch(input, init);
