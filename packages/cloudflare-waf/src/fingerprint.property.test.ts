import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { rawFirewallFingerprint, stableSerialize } from '@daoyuan/cloudflare-waf/fingerprint';

const jsonLeafArb = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -10_000, max: 10_000 }),
  fc.string({ maxLength: 24 }),
);

const ruleObjectArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  node: fc.oneof(
    { depthSize: 'small' },
    jsonLeafArb,
    fc.array(tie('node'), { maxLength: 5 }),
    fc.dictionary(fc.stringMatching(/^[a-z_]{1,12}$/u), tie('node'), { maxKeys: 6 }),
  ),
})).node;

function reverseKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeysDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).reverse()) {
      out[key] = reverseKeysDeep((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

describe('Cloudflare WAF fingerprint key-order invariance', () => {
  it('produces identical stableSerialize & rawFirewallFingerprint regardless of object key insertion order', () => {
    fc.assert(
      fc.property(ruleObjectArb, (value) => {
        const reversed = reverseKeysDeep(value);
        expect(stableSerialize(value)).toBe(stableSerialize(reversed));
        expect(rawFirewallFingerprint(value)).toBe(rawFirewallFingerprint(reversed));
      }),
      { numRuns: 200, seed: 20261234 },
    );
  });
});
