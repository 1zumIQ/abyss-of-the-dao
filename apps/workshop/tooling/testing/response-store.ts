import { WorkersResponseStoreCacheHandler } from '@vinext/cloudflare/cache/response-store-data.runtime';
import { getDataCacheHandler, setDataCacheHandler } from 'vinext/shims/cache';
import { afterEach } from 'vitest';

type Store = NonNullable<ConstructorParameters<typeof WorkersResponseStoreCacheHandler>[0]>;
const previousHandler = getDataCacheHandler();
afterEach(() => setDataCacheHandler(previousHandler));

export function installResponseStorePurge(purge: Store['purge']) {
  setDataCacheHandler(createResponseStoreCacheHandler(purge));
}

/** Keep the installed invalidation adapter, replacing only external storage. */
export function createResponseStoreCacheHandler(purge: Store['purge']) {
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  return new WorkersResponseStoreCacheHandler({
    fetch: unused, put: unused, refresh: unused, invalidate: unused, getTagExpiration: unused,
    purge,
  });
}
