import 'server-only';

import { getWorkshopPublicRegistryReader } from '@/platform/registry/materialized-runtime';

import { createWorkshopRegistryHttpHandlers } from './handlers';

export const workshopRegistryHttpHandlers = createWorkshopRegistryHttpHandlers({
  environment: process.env,
  getRequestService: getWorkshopPublicRegistryReader,
});
