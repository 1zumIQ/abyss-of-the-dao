import 'server-only';

import { createWikiRedisStoreWithPolicy, readRedisRestConfig } from '@/platform/redis/server';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { createRedisShareStore, type ShareStore } from '@daoyuan/sharing/server';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

const recordOnce = createRepeatedFailures<string>();

/** One damaged share is opened again and again; its record names no share. */
function recordUnreadableShare(error: Error): void {
  recordOnce('unreadable', (suppressedRecords) => logWikiServerFailure({
    event: 'wiki_share_unreadable',
    operation: 'share_read',
    stage: 'decode',
    suppressedRecords,
  }, error));
}

let defaultStore: ShareStore | undefined;

function getDefaultStore(): ShareStore {
  if (!defaultStore) {
    const redis = createWikiRedisStoreWithPolicy(readRedisRestConfig());
    defaultStore = createRedisShareStore(redis, recordUnreadableShare);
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
