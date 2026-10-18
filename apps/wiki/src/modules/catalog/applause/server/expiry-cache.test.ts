import { describe, expect, it } from 'vitest';
import { BoundedExpiryCache, BoundedExpiryMap } from './expiry-cache';

describe('BoundedExpiryCache', () => {
  it('expires entries and evicts the oldest live entry at capacity', () => {
    const cache = new BoundedExpiryCache(2);
    cache.set('expired', 999, 0);
    cache.set('first', 2_000, 1_000);
    expect(cache.get('expired', 1_000)).toBeUndefined();
    cache.set('second', 3_000, 1_000);
    cache.set('third', 4_000, 1_000);
    expect(cache.get('first', 1_000)).toBeUndefined();
    expect(cache.get('second', 1_000)).toBe(3_000);
    expect(cache.get('third', 1_000)).toBe(4_000);
  });

  it('refreshes an existing entry without evicting another key', () => {
    const cache = new BoundedExpiryCache(2);
    cache.set('first', 2_000, 1_000);
    cache.set('second', 3_000, 1_000);
    cache.set('first', 4_000, 1_000);
    expect(cache.get('second', 1_000)).toBe(3_000);
    expect(cache.get('first', 1_000)).toBe(4_000);
  });
});

describe('BoundedExpiryMap', () => {
  it('stores structured values, expires them, and evicts the oldest live entry', () => {
    const cache = new BoundedExpiryMap<{ remaining: number }>(2);
    cache.set('a', { remaining: 3 }, 10, 0);
    cache.set('b', { remaining: 2 }, 20, 0);
    expect(cache.get('a', 1)).toEqual({ remaining: 3 });
    cache.set('c', { remaining: 1 }, 30, 1);
    expect(cache.get('a', 1)).toBeUndefined();
    expect(cache.get('b', 1)).toEqual({ remaining: 2 });
    expect(cache.get('b', 20)).toBeUndefined();
  });
});
