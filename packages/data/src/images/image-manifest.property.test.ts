import fc from 'fast-check';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { describe, expect, it } from 'vitest';

import {
  compareUsages,
  createImageProfileFingerprint,
  imageAssetManifestDataSchema,
  usageKey,
  type ImageAssetUsage,
} from './image-manifest';

/** Distinct names that collation ranks equal: an ignorable format character, decomposed accents, case. */
const nameArb = fc.constantFrom('甲', '甲​', '甲\u0000', 'é', 'é', 'a', 'A');
const usageArb: fc.Arbitrary<ImageAssetUsage> = fc.record({
  version: fc.constantFrom(...REGISTERED_VERSION_KEYS.slice(0, 2)),
  name: nameArb,
  index: fc.nat(2),
});
const usagesArb = fc.uniqueArray(usageArb, { selector: usageKey, minLength: 1, maxLength: 8 });

function manifest(usages: readonly ImageAssetUsage[]) {
  const sourceUrl = 'https://example.com/source.png';
  const variant = (key: string) => ({
    key,
    url: `https://cdn.example.com/${key}`,
    outputHash: 'b'.repeat(64),
    width: 10,
    height: 20,
    bytes: 100,
  });
  const profileFingerprint = createImageProfileFingerprint();
  return {
    generatedAt: new Date(0).toISOString(),
    profileFingerprint,
    entries: {
      [sourceUrl]: {
        sourceUrl,
        sourceHash: 'a'.repeat(64),
        profileFingerprint,
        usages,
        variants: {
          image: { ...variant('image.webp'), blurDataURL: 'data:image/webp;base64,AAAA' },
          og: variant('og.jpg'),
        },
      },
    },
  };
}

describe('image asset usage order', () => {
  it('ranks two usages equal exactly when they are the same usage, in opposite directions otherwise', () => {
    fc.assert(
      fc.property(usageArb, usageArb, (left, right) => {
        const forward = compareUsages(left, right);
        expect(forward === 0).toBe(usageKey(left) === usageKey(right));
        expect(Math.sign(forward) + Math.sign(compareUsages(right, left))).toBe(0);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('stores the same usage order whatever order the usages arrive in', () => {
    fc.assert(
      fc.property(usagesArb.chain((usages) => fc.tuple(
        fc.constant(usages),
        fc.shuffledSubarray(usages, { minLength: usages.length, maxLength: usages.length }),
      )), ([usages, shuffled]) => {
        const stored = (input: readonly ImageAssetUsage[]) => Object.values(
          imageAssetManifestDataSchema.parse(manifest(input)).entries,
        )[0]!.usages.map(usageKey);
        expect(stored(shuffled)).toEqual(stored(usages));
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });
});
