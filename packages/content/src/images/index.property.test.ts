import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  IMAGE_INDEX_SCHEMA_VERSION,
  MANAGED_IMAGE_OG_MAX_HEIGHT,
  MANAGED_IMAGE_OG_PROFILE,
  imageCommentSchema,
  imageIndexSchemaV2,
  imageNameSchema,
  managedImageOgSize,
} from './index';
import { IMAGE_COMMENT_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH } from './limits';

/** Every ECMAScript WhiteSpace and LineTerminator code point, the set `trim` removes. */
const WHITESPACE = [
  '\t', '\n', '\v', '\f', '\r', ' ', ' ', ' ', ' ', ' ',
  ' ', ' ', ' ', ' ', '　', '﻿',
] as const;

const textUnit = fc.oneof(
  fc.constantFrom(...WHITESPACE),
  fc.constantFrom('名', 'a', '​', '\ud840', '\udc00', '𠀀', '|'),
);

/** Text near a length limit: a repeated unit between optional edge units. */
function textAround(limit: number) {
  return fc.tuple(
    fc.array(textUnit, { maxLength: 3 }),
    textUnit,
    fc.integer({ min: 0, max: limit + 2 }),
    fc.array(textUnit, { maxLength: 3 }),
  ).map(([before, repeated, count, after]) => `${before.join('')}${repeated.repeat(count)}${after.join('')}`);
}

function admitsAsImageText(value: string, maxLength: number): boolean {
  return value !== '' && Array.from(value).length <= maxLength && value.trim() === value;
}

describe('image metadata text', () => {
  it.each([
    ['name', imageNameSchema, IMAGE_NAME_MAX_LENGTH],
    ['comment', imageCommentSchema, IMAGE_COMMENT_MAX_LENGTH],
  ] as const)('admits an image %s exactly when it is non-empty, trimmed and within its length limit', (_, schema, maxLength) => {
    fc.assert(
      fc.property(fc.oneof(textAround(maxLength), fc.string({ unit: textUnit, maxLength: 12 })), (value) => {
        expect(schema.safeParse(value).success).toBe(admitsAsImageText(value, maxLength));
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });
});

describe('image index entity names', () => {
  const image = { url: 'https://example.com/a.png', theme: 'default', tags: [] };
  const specialNames = [...new Set(['__proto__', ...Object.getOwnPropertyNames(Object.prototype)])];

  it.each(specialNames)('for every Object.prototype property name, keeps %s as an ordinary own entity', (name) => {
    const input = JSON.parse(JSON.stringify({
      schemaVersion: IMAGE_INDEX_SCHEMA_VERSION,
      data: { entities: { 甲: { type: 'character', images: [image] } } },
    }).replace('"甲"', JSON.stringify(name))) as unknown;

    const decoded = imageIndexSchemaV2.parse(input);

    expect(Object.keys(decoded.data.entities)).toEqual([name]);
    expect(Object.getOwnPropertyDescriptor(decoded.data.entities, name)?.value).toMatchObject({ type: 'character' });
    expect(Object.getPrototypeOf(decoded.data.entities)).toBe(Object.prototype);
  });
});

describe('managed image OG size', () => {
  const size = fc.record({
    width: fc.integer({ min: 1, max: 1_000_000 }),
    height: fc.integer({ min: 1, max: 1_000_000 }),
  });

  it('always has the profile width and a positive height within the bound', () => {
    fc.assert(
      fc.property(size, (source) => {
        const og = managedImageOgSize(source);
        expect(og.width).toBe(MANAGED_IMAGE_OG_PROFILE.width);
        expect(Number.isSafeInteger(og.height)).toBe(true);
        expect(og.height).toBeGreaterThanOrEqual(1);
        expect(og.height).toBeLessThanOrEqual(MANAGED_IMAGE_OG_MAX_HEIGHT);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('keeps the source aspect ratio within half a pixel whenever it fits the bound', () => {
    fc.assert(
      fc.property(size, (source) => {
        const og = managedImageOgSize(source);
        const exactHeight = (source.height * og.width) / source.width;
        if (exactHeight >= 1 && exactHeight <= MANAGED_IMAGE_OG_MAX_HEIGHT) {
          expect(Math.abs(og.height - exactHeight)).toBeLessThanOrEqual(0.5);
        }
      }),
      { numRuns: 300, seed: 20261209 },
    );
  });

  it('never shrinks when the source grows taller at the same width', () => {
    fc.assert(
      fc.property(size, fc.integer({ min: 1, max: 1_000_000 }), (source, extra) => {
        const taller = { width: source.width, height: source.height + extra };
        expect(managedImageOgSize(taller).height).toBeGreaterThanOrEqual(managedImageOgSize(source).height);
      }),
      { numRuns: 300, seed: 20261210 },
    );
  });
});
