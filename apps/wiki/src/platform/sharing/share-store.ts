import 'server-only';

import { createWikiRedisStoreWithPolicy, readRedisRestConfig } from '@/platform/redis/server';
import { createRedisShareStore, type ShareStore } from '@daoyuan/sharing/server';

let defaultStore: ShareStore | undefined;

function getDefaultStore(): ShareStore {
  if (!defaultStore) {
    const redis = createWikiRedisStoreWithPolicy(readRedisRestConfig());
    defaultStore = createRedisShareStore(redis);
  }
  return defaultStore;
}

/** Wiki's Redis instance binding; the store is created on first use. */
export const defaultShareStore: ShareStore = {
  create(id, payload, ttlSeconds) {
    return getDefaultStore().create(id, payload, ttlSeconds);
  },
  get(id) {
    return getDefaultStore().get(id);
  },
};
