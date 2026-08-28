import 'server-only';

import {
  revalidateWorkshopConsumerPages,
} from '@/modules/registry/server/consumer-page-cache';

import { createWorkshopConsumerCacheRefreshHandler } from './handler';

export const workshopConsumerCacheRefreshHandler = (
  createWorkshopConsumerCacheRefreshHandler({
    environment: process.env,
    refreshConsumerPages: revalidateWorkshopConsumerPages,
  })
);
