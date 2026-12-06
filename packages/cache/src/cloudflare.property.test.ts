import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { createCloudflareRuntimeCache } from '@daoyuan/cache/cloudflare';

describe('Cloudflare runtime cache TTL bounds', () => {
  it('rejects every non-positive, non-integer, or non-finite TTL before touching Cache API', async () => {
    const cache = createCloudflareRuntimeCache('https://cache.daoyuan.invalid');
    const invalidTtlArb = fc.oneof(
      fc.integer({ min: -1_000_000, max: 0 }),
      fc.constantFrom(
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        0.5,
        -0.1,
        Number.MAX_SAFE_INTEGER + 1,
      ),
    );

    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 32 }), invalidTtlArb, async (key, ttl) => {
        await expect(cache.set(key, { ok: true }, { ttl })).rejects.toThrow(TypeError);
      }),
      { numRuns: 150, seed: 20261222 },
    );
  });
});
