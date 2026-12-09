import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { getModalImageAspect, getModalMediaStyle } from './index';

/** Any finite positive side, including the extremes whose ratio overflows or underflows. */
const sideArb = fc.oneof(
  fc.double({ min: Number.MIN_VALUE, max: Number.MAX_VALUE, noNaN: true }),
  fc.integer({ min: 1, max: 20_000 }),
  fc.constantFrom(Number.MIN_VALUE, Number.MAX_VALUE, 1e-300, 1e300),
);
const anySideArb = fc.oneof(
  sideArb,
  fc.constantFrom(0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
  fc.double(),
);
const sizeArb = fc.option(
  fc.record({ width: anySideArb, height: anySideArb }, { requiredKeys: [] }),
  { nil: undefined },
);

/** A non-negative CSS <number> token. */
const CSS_NUMBER = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/u;

describe('modal media geometry', () => {
  it('reports an aspect only as a finite positive ratio with a finite inverse, for any size', () => {
    fc.assert(
      fc.property(sizeArb, (size) => {
        const aspect = getModalImageAspect(size);
        if (aspect !== undefined) {
          expect(Number.isFinite(aspect)).toBe(true);
          expect(aspect).toBeGreaterThan(0);
          expect(Number.isFinite(1 / aspect)).toBe(true);
        }
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });

  it('publishes finite CSS numbers with the frame aspect clamped to the portrait range, for any size', () => {
    fc.assert(
      fc.property(sizeArb, (size) => {
        const style = getModalMediaStyle(size);
        const values = [style['--modal-media-aspect'], style['--modal-image-aspect'], style['--modal-image-height-ratio']];
        for (const value of values) {
          expect(value).toMatch(CSS_NUMBER);
          expect(Number.isFinite(Number(value))).toBe(true);
        }
        const frame = Number(style['--modal-media-aspect']);
        expect(frame).toBeGreaterThanOrEqual(0.62);
        expect(frame).toBeLessThanOrEqual(0.78);
      }),
      { numRuns: 300, seed: 20261212 },
    );
  });

  it('keeps the published image aspect within rounding of width over height for pixel sizes', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20_000 }), fc.integer({ min: 1, max: 20_000 }), (width, height) => {
        const style = getModalMediaStyle({ width, height });
        expect(Math.abs(Number(style['--modal-image-aspect']) - width / height)).toBeLessThanOrEqual(0.0005);
        expect(Math.abs(Number(style['--modal-image-height-ratio']) - height / width)).toBeLessThanOrEqual(0.0005);
      }),
      { numRuns: 300, seed: 20261213 },
    );
  });

  // Open: three decimals round the aspect of a very tall image to zero, which CSS
  // then divides by and uses as an aspect-ratio. Minimal counterexample:
  // { width: 1, height: 2001 } publishes '--modal-image-aspect': '0'.
  it.fails('publishes a positive image aspect for every positive pixel size', () => {
    const pixelsArb = fc.oneof(fc.integer({ min: 1, max: 20_000 }), fc.constantFrom(1, 2, 20_000));
    fc.assert(
      fc.property(pixelsArb, pixelsArb, (width, height) => {
        expect(Number(getModalMediaStyle({ width, height })['--modal-image-aspect'])).toBeGreaterThan(0);
      }),
      { numRuns: 300, seed: 20261214 },
    );
  });
});
