import 'server-only';

import { createUpstashRedisStore } from '@daoyuan/redis/server';
import { createRedisShareStore, type ShareStore } from '@daoyuan/sharing/server';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { readWorkshopRedisConfig } from '@/platform/providers/redis';

let store: ShareStore | undefined;

/** The shares of this deployment, in the Redis every App of the site reads them from. */
export function workshopShareStore(): ShareStore {
  store ??= createRedisShareStore(createUpstashRedisStore(readWorkshopRedisConfig(process.env)), (error) => {
    reportWorkshopFailure(error, { boundary: 'next-request', subsystem: 'registry', operation: 'read_share', level: 'warning' });
  });
  return store;
}
