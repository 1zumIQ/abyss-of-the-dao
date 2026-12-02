import { afterEach, describe, expect, it } from 'vitest';
import { createElement, Fragment, lazy, type ReactNode } from 'react';

import {
  consumePrefetchResponse,
  getPrefetchCache,
  getPrefetchedUrls,
  peekPrefetchedRenderedHref,
  type PrefetchCacheEntry,
} from '../../../node_modules/vinext/dist/shims/app-router-navigation.js';
import { AppElementsWire, getMountedSlotIdsHeader } from '../../../node_modules/vinext/dist/server/app-elements.js';
import { RedirectBoundary } from '../../../node_modules/vinext/dist/shims/error-boundary.js';
import { BfcacheSegmentBoundary } from '../../../node_modules/vinext/dist/shims/slot.js';

const target = 'http://localhost/target?_rsc';
const routeMetadata = { __route: 'route:/target', __rootLayout: null };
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
    preparedElements: slotId === null ? undefined : { ...routeMetadata, [slotId]: 'Prepared modal' },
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

  it('reads fresh route identity from a shell without consuming it', () => {
    const entry = seedPreparedPrefetch(null);
    entry.cacheForNavigation = false;

    expect(peekPrefetchedRenderedHref('/target?_rsc=navigation')).toBe('/target');
    expect(peekPrefetchedRenderedHref('/target?different=query')).toBeNull();
    expect(consumePrefetchResponse(target)).toBeNull();

    entry.snapshot!.redirectHeader = '/sign-in';
    expect(peekPrefetchedRenderedHref(target)).toBeNull();
    delete entry.snapshot!.redirectHeader;
    entry.expiresAt = Date.now() - 1;
    expect(peekPrefetchedRenderedHref(target)).toBeNull();
  });

  it('reuses an empty modal wrapped in the framework route boundaries', () => {
    const entry = seedPreparedPrefetch(null);
    entry.mountedSlotsHeader = modalSlot;
    entry.snapshot!.mountedSlotsHeader = modalSlot;
    // This is the decoded catch-all/default slot, including its segment and redirect wrappers.
    const slotProps = {
      id: 'modal-segment', stateKey: 'gallery',
      children: createElement(RedirectBoundary, null, createElement(Fragment, null, null)),
    };
    entry.preparedElements = { ...routeMetadata, [modalSlot]: createElement(BfcacheSegmentBoundary, slotProps) };
    expect(getMountedSlotIdsHeader(entry.preparedElements)).toBeNull();
    expect(consumePrefetchResponse(target, null, null)).not.toBeNull();
  });

  it.each([
    createElement('dialog', null, 'Details'),
    createElement(() => createElement('dialog', null, 'Client-owned details')),
    createElement('div'),
    createElement(lazy(() => new Promise<never>(() => {}))),
    [null, createElement('dialog', { key: 'details' }, 'Details')],
  ])('keeps nonempty and unresolved slot content contextual (%#)', (children: ReactNode) => {
    const elements = { ...routeMetadata, [modalSlot]: createElement(RedirectBoundary, null, children) };
    expect(getMountedSlotIdsHeader(elements)).toBe(modalSlot);
  });

  it.each([null, 'slot:other:/(route-modal)'])(
    'rejects a prepared response without the required mounted slot: %s',
    (slotId) => {
      seedPreparedPrefetch(slotId);

      expect(consumePrefetchResponse(target, null, modalSlot)).toBeNull();
    },
  );
});
