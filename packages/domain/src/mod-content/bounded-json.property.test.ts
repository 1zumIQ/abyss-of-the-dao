import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isWellFormedUnicode } from '@daoyuan/schema/text';

import {
  decodeWorkshopBoundedJsonText,
  WorkshopBoundedJsonError,
  WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS,
} from './bounded-json';

const stringArb = fc.oneof(
  fc.string({ maxLength: 6 }),
  fc.constantFrom('', '道源', '\u{1F600}', '"\\', '\u0000', '__proto__', 'é'),
).filter(isWellFormedUnicode);
const jsonArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.constant(null),
    fc.boolean(),
    fc.integer(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    stringArb,
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(stringArb, tie('value'), { maxKeys: 4 }),
  ),
})).value;
const textArb = fc.tuple(jsonArb, fc.constantFrom(undefined, 0, 1, '\t'))
  .map(([value, indent]) => JSON.stringify(value, null, indent));

// The decoder's parameter type is the shipped limits' literal type; tests vary each value.
type Limits = { readonly [Key in keyof typeof WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS]: number };

function failureCode(text: string, limits: Limits): string | null {
  try {
    decodeWorkshopBoundedJsonText(text, limits as typeof WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS);
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(WorkshopBoundedJsonError);
    return (error as WorkshopBoundedJsonError).code;
  }
}

describe('bounded JSON decoding', () => {
  it('reads what JSON.parse reads and reports usage that is exactly tight for every limit', () => {
    fc.assert(
      fc.property(textArb, (text) => {
        const { value, resourceUsage } = decodeWorkshopBoundedJsonText(text);
        expect(value).toEqual(JSON.parse(text));
        expect(resourceUsage.utf8Bytes).toBe(Buffer.byteLength(text));

        const tight: Limits = {
          utf8Bytes: resourceUsage.utf8Bytes,
          jsonDepth: resourceUsage.jsonDepth,
          jsonNodes: resourceUsage.jsonNodes,
          stringUtf8Bytes: resourceUsage.maxStringUtf8Bytes,
        };
        expect(failureCode(text, tight)).toBeNull();
        expect(failureCode(text, { ...tight, utf8Bytes: tight.utf8Bytes - 1 })).toBe('input-bytes-exceeded');
        expect(failureCode(text, { ...tight, jsonNodes: tight.jsonNodes - 1 })).toBe('node-limit-exceeded');
        if (tight.jsonDepth > 0) {
          expect(failureCode(text, { ...tight, jsonDepth: tight.jsonDepth - 1 })).toBe('nesting-depth-exceeded');
        }
        if (tight.stringUtf8Bytes > 0) {
          expect(failureCode(text, { ...tight, stringUtf8Bytes: tight.stringUtf8Bytes - 1 }))
            .toBe('string-bytes-exceeded');
        }
      }),
      { numRuns: 300, seed: 20261234 },
    );
  });

  it('rejects any object that repeats a member name, wherever it is nested', () => {
    fc.assert(
      fc.property(jsonArb, stringArb, fc.nat(3), (value, key, depth) => {
        let text = `{${JSON.stringify(key)}:1,${JSON.stringify(key)}:2}`;
        for (let level = 0; level < depth; level += 1) text = `[${JSON.stringify(value)},${text}]`;
        expect(failureCode(text, WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS)).toBe('duplicate-key');
      }),
      { numRuns: 100, seed: 20261235 },
    );
  });

  // Counterexample: '\uFEFF[]'. The decoder strips a leading BOM before
  // JSON.parse, but the jsonc-parser scan that runs first already rejects it as
  // 'invalid-json'. Byte callers never pass one (TextDecoder and Blob.text()
  // drop it), so only a text caller holding a BOM is affected.
  it.fails('reads a text with a leading byte order mark like the same text without it', () => {
    fc.assert(
      fc.property(textArb, (text) => {
        expect(decodeWorkshopBoundedJsonText(`\uFEFF${text}`).value).toEqual(JSON.parse(text));
      }),
      { numRuns: 50, seed: 20261236 },
    );
  });
});
