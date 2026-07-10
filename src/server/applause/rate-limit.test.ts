import {
  APPLAUSE_LIMITER_SUFFIXES,
  BoundedExpiryMap,
  getApplauseLimiterPrefix,
} from './rate-limit';

describe('applause rate limiter isolation', () => {
  it('uses eight stable and distinct environment-scoped prefixes', () => {
    const prefixes = APPLAUSE_LIMITER_SUFFIXES.map((suffix) => (
      getApplauseLimiterPrefix('preview', suffix)
    ));
    expect(prefixes).toEqual([
      'applause:v1:preview:rl:src-read-req',
      'applause:v1:preview:rl:global-read-req',
      'applause:v1:preview:rl:src-write-req',
      'applause:v1:preview:rl:global-write-req',
      'applause:v1:preview:rl:src-delta-10s',
      'applause:v1:preview:rl:src-delta-10m',
      'applause:v1:preview:rl:src-delta-24h',
      'applause:v1:preview:rl:global-delta-1m',
    ]);
    expect(new Set(prefixes).size).toBe(8);
  });

  it('cleans expired entries and never exceeds its fixed capacity', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const cache = new BoundedExpiryMap(2);
      cache.set('expired', 999);
      cache.set('first', 2_000);
      cache.set('second', 3_000);
      expect([...cache.keys()]).toEqual(['first', 'second']);
      cache.set('third', 4_000);
      expect([...cache.keys()]).toEqual(['second', 'third']);
      expect(cache.size).toBe(2);
    } finally {
      now.mockRestore();
    }
  });
});
