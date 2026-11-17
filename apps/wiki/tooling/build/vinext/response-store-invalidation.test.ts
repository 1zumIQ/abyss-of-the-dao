// @vitest-environment node

import { WorkersResponseStoreCacheHandler } from '@vinext/cloudflare/cache/response-store-data.runtime';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { describe, expect, it, vi } from 'vitest';

type Store = NonNullable<ConstructorParameters<typeof WorkersResponseStoreCacheHandler>[0]>;

function fixture() {
  const accepted = { backingStoreUpdated: true, edgePurgeAccepted: true };
  const unused = async (): Promise<never> => { throw new Error('Unexpected storage operation'); };
  const store = {
    fetch: unused, put: unused, refresh: unused, getTagExpiration: unused,
    purge: vi.fn<Store['purge']>(async () => accepted),
    invalidate: vi.fn<Store['invalidate']>(async () => accepted),
  } satisfies Store;
  return { store, handler: new WorkersResponseStoreCacheHandler(store) };
}

describe('Workers Response Store invalidation acceptance', () => {
  it.each(['purge', 'invalidate'] as const)('awaits accepted %s and preserves tag identity', async operation => {
    const { store, handler } = fixture();
    const tags = ['Public-Pages', 'public-pages', '人物'];
    await handler.revalidateTag(tags, operation === 'purge' ? { expire: 0 } : { expire: 60 });
    expect(store[operation]).toHaveBeenCalledExactlyOnceWith({
      tags: tags.map(encodeCloudflareCacheTag),
      ...(operation === 'invalidate' ? { expire: 60 } : {}),
    });
  });

  it.each(['purge', 'invalidate'] as const)('rejects an unsuccessful edge %s so callers can retry', async operation => {
    const { store, handler } = fixture();
    store[operation].mockResolvedValueOnce({ backingStoreUpdated: true, edgePurgeAccepted: false });
    // The patched vinext handler throws a plain Error with only this message (patches/@vinext__cloudflare).
    await expect(handler.revalidateTag('public-pages', { expire: operation === 'purge' ? 0 : 60 }))
      .rejects.toThrow('Cloudflare cache purge failed');
  });

  it('accepts an empty match set when the edge update succeeds', async () => {
    const { store, handler } = fixture();
    store.purge.mockResolvedValueOnce({ backingStoreUpdated: false, edgePurgeAccepted: true });
    await expect(handler.revalidateTag('no-matches', { expire: 0 })).resolves.toBeUndefined();
  });

  it('propagates storage exceptions to the existing retry boundary', async () => {
    const { store, handler } = fixture();
    const error = new Error('Store unavailable');
    store.purge.mockRejectedValueOnce(error);
    await expect(handler.revalidateTag('public-pages', { expire: 0 })).rejects.toBe(error);
    expect(store.purge).toHaveBeenCalledOnce();
  });

  it('does not invalidate for an empty tag list', async () => {
    const { store, handler } = fixture();
    await handler.revalidateTag([]);
    expect(store.purge).not.toHaveBeenCalled();
    expect(store.invalidate).not.toHaveBeenCalled();
  });
});
