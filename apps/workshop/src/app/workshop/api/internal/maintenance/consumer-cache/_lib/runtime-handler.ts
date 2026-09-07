import 'server-only';

import {
  revalidateWorkshopConsumerCache,
} from '@/modules/registry/server/consumer-cache';

import { createWorkshopConsumerCacheRefreshHandler } from './handler';

export const workshopConsumerCacheRefreshHandler = (
  createWorkshopConsumerCacheRefreshHandler({
    environment: process.env,
    refreshConsumerPages: revalidateWorkshopConsumerCache,
  })
);
