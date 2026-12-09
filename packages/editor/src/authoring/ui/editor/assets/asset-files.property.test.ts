import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

import { uniqueAssetPath } from './asset-files';

// Existing Draft paths, crowded around the suggested default and its numbered successors.
const existingPathArb = fc.oneof(
  fc.integer({ min: 1, max: 12 }).map((index) => (index === 1 ? 'assets/image.webp' : `assets/image-${index}.webp`)),
  fc.constantFrom(WORKSHOP_DYMOD_COVER_ASSET_PATH, 'assets/image-0.webp', 'assets/images.webp', 'assets/ui/image.webp'),
);

describe('Suggested asset upload path', () => {
  it('suggests a valid path that no existing asset uses', () => {
    fc.assert(
      fc.property(fc.array(existingPathArb, { maxLength: 16 }), (existing) => {
        const path = uniqueAssetPath(existing);

        expect(existing).not.toContain(path);
        expect(path).not.toBe(WORKSHOP_DYMOD_COVER_ASSET_PATH);
        expect(assetPathSchemaV1.safeParse(path).success).toBe(true);
        // Taking the suggestion moves the next suggestion on to another free path.
        const next = uniqueAssetPath([...existing, path]);
        expect(next).not.toBe(path);
        expect([...existing, path]).not.toContain(next);
      }),
      { numRuns: 200, seed: 20261216 },
    );
  });

  it('keeps the preferred path whenever it is free', () => {
    fc.assert(
      fc.property(fc.array(existingPathArb, { maxLength: 16 }), (existing) => {
        const free = existing.filter((path) => path !== 'assets/image.webp');
        expect(uniqueAssetPath(free)).toBe('assets/image.webp');
      }),
      { numRuns: 100, seed: 20261217 },
    );
  });
});
