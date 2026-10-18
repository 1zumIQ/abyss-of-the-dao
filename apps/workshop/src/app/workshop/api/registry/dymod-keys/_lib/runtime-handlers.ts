import 'server-only';

import {
  createDrizzlePublishedSigningKeyIdReader,
} from '@/modules/registry/server/drizzle-published-signing-key-id-reader';

import { createWorkshopDymodKeyRegistryHttpHandlers } from './handlers';

export const workshopDymodKeyRegistryHttpHandlers =
  createWorkshopDymodKeyRegistryHttpHandlers({
    environment: process.env,
    publishedSigningKeyIdReader: createDrizzlePublishedSigningKeyIdReader(
      process.env,
    ),
  });
