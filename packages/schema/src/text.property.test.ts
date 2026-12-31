import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { codeUnitCut, compareBinaryText, isWellFormedUnicode, utf8Prefix } from '@daoyuan/schema/text';

const textArb = fc
  .array(
    fc.oneof(
      fc.constantFrom('a', 'Z', '0', '道', '渊', '\uE000', '\uFFFF', '\u{10000}', '😀', '\uD800', '\uDC00'),
      fc.string({ maxLength: 6 }),
    ),
    { maxLength: 8 },
  )
  .map((parts) => parts.join(''));

describe('UTF-8 byte text order', () => {
  it('agrees with comparing the encoded bytes across ASCII, CJK, astral and lone surrogates', () => {
    fc.assert(
      fc.property(textArb, textArb, (left, right) => {
        expect(Math.sign(compareBinaryText(left, right)))
          .toBe(Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8')));
      }),
      { numRuns: 300, seed: 20261241 },
    );
  });
});

describe('UTF-8 byte text order at code-unit boundaries', () => {
  it('agrees with the encoded bytes for every pair of boundary code units', () => {
    const parts = ['', 'abc', '道', '\u007f', '\u0080', '\u07ff', '\u0800', '\ud7ff',
      '\ud800', '\udbff', '\udc00', '\udfff', '\ue000', '\ufffd', '\uffff', '𐀀', '😀'];
    const texts = parts.flatMap((a) => parts.map((b) => a + b));
    const encoded = texts.map((text) => Buffer.from(text, 'utf8'));
    const mismatches = texts.flatMap((left, i) => texts
      .filter((right, j) => Math.sign(compareBinaryText(left, right)) !== encoded[i]!.compare(encoded[j]!))
      .map((right) => [left, right]));
    expect(mismatches).toEqual([]);
  });
});

describe('code-unit cuts', () => {
  it('keeps the longest prefix within the limit that splits no surrogate pair', () => {
    fc.assert(
      fc.property(textArb, fc.nat(20), (value, maximum) => {
        const cut = codeUnitCut(value, maximum);
        expect(cut).toBeLessThanOrEqual(Math.min(maximum, value.length));
        // At most one code unit is given up, and only for a pair the limit would split.
        const boundaries = new Set([0]);
        let offset = 0;
        for (const character of value) boundaries.add(offset += character.length);
        expect(boundaries.has(cut)).toBe(true);
        expect([...boundaries].filter((boundary) => boundary <= maximum).at(-1)).toBe(cut);
        if (isWellFormedUnicode(value)) expect(isWellFormedUnicode(value.slice(0, cut))).toBe(true);
      }),
      { numRuns: 300, seed: 20261222 },
    );
  });
});

describe('UTF-8 prefixes', () => {
  it('keeps the longest run of whole code points within the byte limit', () => {
    fc.assert(
      fc.property(textArb, fc.integer({ min: 0, max: 40 }), (value, maximum) => {
        const prefixes = Array.from(value).reduce((all, point) => [...all, all.at(-1)! + point], ['']);
        expect(utf8Prefix(value, maximum))
          .toBe(prefixes.filter((prefix) => Buffer.byteLength(prefix, 'utf8') <= maximum).at(-1));
      }),
      { numRuns: 300, seed: 20261241 },
    );
  });
});
