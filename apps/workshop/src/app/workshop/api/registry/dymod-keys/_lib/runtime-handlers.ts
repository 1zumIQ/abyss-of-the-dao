import 'server-only';

import { createDrizzlePublishedSigningKeyIdReader } from '@/modules/registry/server';

import { createWorkshopDymodKeyRegistryHttpHandlers } from './handlers';

export const workshopDymodKeyRegistryHttpHandlers =
  createWorkshopDymodKeyRegistryHttpHandlers({
    environment: process.env,
    publishedSigningKeyIdReader: createDrizzlePublishedSigningKeyIdReader(
      process.env,
    ),
  });
