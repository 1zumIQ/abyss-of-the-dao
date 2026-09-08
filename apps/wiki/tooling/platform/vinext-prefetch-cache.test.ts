import { afterEach, describe, expect, it } from 'vitest';

import {
  consumePrefetchResponse,
  getPrefetchCache,
  getPrefetchedUrls,
  type PrefetchCacheEntry,
} from '../../node_modules/vinext/dist/shims/navigation.js';
import { AppElementsWire } from '../../node_modules/vinext/dist/server/app-elements.js';

const target = 'http://localhost/target?_rsc';
const modalSlot = 'slot:modal:/(route-modal)';

function seedPreparedPrefetch(slotId: string | null) {
  const entry: PrefetchCacheEntry = {
    timestamp: Date.now(),
    expiresAt: Date.now() + 60_000,
    outcome: 'cache-seeded',
    mountedSlotsHeader: null,
    snapshot: {
      buffer: new ArrayBuffer(0),
      contentType: 'text/x-component',
      paramsHeader: null,
      renderedPathAndSearch: '/target',
      mountedSlotsHeader: null,
      url: target,
    },
    preparedElements: slotId === null ? undefined : { [slotId]: 'Prepared modal' },
  };
  getPrefetchCache().set(AppElementsWire.encodeCacheKey(target, null), entry);
  return entry;
}

describe('vinext prepared prefetch reuse', () => {
  afterEach(() => {
    getPrefetchCache().clear();
    getPrefetchedUrls().clear();
  });

  it('consumes the prepared response when its revealed slots match navigation', () => {
    const entry = seedPreparedPrefetch(modalSlot);

    expect(consumePrefetchResponse(target, null, modalSlot)).toMatchObject({
      preparedElements: entry.preparedElements,
      url: target,
    });
    expect(getPrefetchCache().size).toBe(0);
  });

  it.each([null, 'slot:other:/(route-modal)'])(
    'rejects a prepared response without the required mounted slot: %s',
    (slotId) => {
      seedPreparedPrefetch(slotId);

      expect(consumePrefetchResponse(target, null, modalSlot)).toBeNull();
    },
  );
});
