import { describe, expect, it } from 'vitest';
import { BoundedExpiryCache } from './expiry-cache';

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

describe('BoundedExpiryCache validation', () => {
  it('rejects invalid capacities', () => {
    expect(() => new BoundedExpiryCache(0)).toThrow('positive integer');
    expect(() => new BoundedExpiryCache(1.5)).toThrow('positive integer');
  });
});
