import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { formatBytes } from './format-bytes';

const UNIT_BYTES = { B: 1, KiB: 1_024, MiB: 1_024 ** 2 } as const;

/** The size a reader takes from the label: its figure times its unit. */
function readBack(label: string): Readonly<{ figure: number; unit: keyof typeof UNIT_BYTES; bytes: number }> {
  const match = /^([\d,]+(?:\.\d)?) (B|KiB|MiB)$/u.exec(label);
  if (match === null) throw new TypeError(`Unexpected size label: ${label}`);
  const figure = Number(match[1]!.replaceAll(',', ''));
  const unit = match[2] as keyof typeof UNIT_BYTES;
  return { figure, unit, bytes: figure * UNIT_BYTES[unit] };
}

const sizeArb = fc.oneof(
  fc.integer({ min: 0, max: 2 ** 40 }),
  // Around each unit boundary, where rounding can reach the next unit.
  fc.integer({ min: 1_000, max: 1_100 }),
  fc.integer({ min: 1_024 ** 2 - 200, max: 1_024 ** 2 + 200 }),
);

describe('formatBytes', () => {
  it('never shows a figure of 1024 or more in a unit below the largest', () => {
    fc.assert(
      fc.property(sizeArb, fc.constantFrom('en' as const, 'zh' as const), (size, locale) => {
        const { figure, unit } = readBack(formatBytes(size, locale));
        if (unit !== 'MiB') expect(figure).toBeLessThan(1_024);
      }),
      { numRuns: 300, seed: 20261252 },
    );
  });

  it('shows a larger size as no smaller than a smaller one, within one rounding step', () => {
    fc.assert(
      fc.property(sizeArb, sizeArb, (left, right) => {
        const [small, large] = left <= right ? [left, right] : [right, left];
        expect(readBack(formatBytes(small)).bytes).toBeLessThanOrEqual(readBack(formatBytes(large)).bytes);
        const shown = readBack(formatBytes(small));
        expect(Math.abs(shown.bytes - small)).toBeLessThanOrEqual(0.05 * UNIT_BYTES[shown.unit]);
      }),
      { numRuns: 300, seed: 20261253 },
    );
  });
});
