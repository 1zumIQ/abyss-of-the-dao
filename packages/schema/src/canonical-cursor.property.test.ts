import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { decodeCanonicalCursor, encodeCanonicalCursor } from '@daoyuan/schema/canonical-cursor';

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const MAXIMUM_LENGTH = 1_024;

/** A position as the paged routes keep it: a timestamp and an ID, or any other text. */
const cursorArb = fc.record({
  submittedAt: fc.oneof(fc.date({ noInvalidDate: true }).map((date) => date.toISOString()), fc.string({ unit: 'binary', maxLength: 20 })),
  submissionId: fc.uuid({ version: 7 }),
});

/** The canonical form, built independently: sorted keys, no whitespace, then unpadded base64url. */
function canonicalEncoding(cursor: Readonly<Record<string, string>>): string {
  const json = `{${Object.keys(cursor).sort().map((key) => `${JSON.stringify(key)}:${JSON.stringify(cursor[key])}`).join(',')}}`;
  return Buffer.from(json, 'utf8').toString('base64url');
}

const whitespaceArb = fc.constantFrom('', '', '', ' ', '\n', '\t ');

/** Any JSON text of the same object: keys in any order, whitespace between tokens, optional `\u` escapes. */
const jsonVariantArb = (cursor: Readonly<Record<string, string>>) => fc.tuple(
  fc.shuffledSubarray(Object.keys(cursor), { minLength: Object.keys(cursor).length }),
  fc.array(whitespaceArb, { minLength: 8, maxLength: 8 }),
  fc.boolean(),
).map(([keys, spaces, escapeHyphens]) => {
  const string = (value: string) => {
    const quoted = JSON.stringify(value);
    return escapeHyphens ? quoted.replaceAll('-', '\\u002d') : quoted;
  };
  const members = keys.map((key, index) => (
    `${spaces[index * 3]}${string(key)}${spaces[index * 3 + 1]}:${spaces[index * 3 + 2]}${string(cursor[key]!)}`
  ));
  return `${spaces[6]}{${members.join(',')}}${spaces[7]}`;
});

/** Base64url spellings of the same bytes: canonical, with unused trailing bits set, or padded. */
const base64VariantArb = (bytes: Buffer) => fc.tuple(fc.nat(15), fc.boolean()).map(([bits, padded]) => {
  const canonical = bytes.toString('base64url');
  const unusedBits = bytes.byteLength % 3 === 1 ? 0b1111 : bytes.byteLength % 3 === 2 ? 0b11 : 0;
  const last = BASE64URL_ALPHABET.indexOf(canonical.at(-1)!);
  const spelled = `${canonical.slice(0, -1)}${BASE64URL_ALPHABET[(last & ~unusedBits) | (bits & unusedBits)]}`;
  const padding = padded && bytes.byteLength % 3 !== 0 ? '='.repeat(3 - (bytes.byteLength % 3)) : '';
  return `${spelled}${padding}`;
});

describe('canonical pagination cursors', () => {
  it('decodes every encoded cursor back to itself, as the independent canonical form', () => {
    fc.assert(
      fc.property(cursorArb, (cursor) => {
        const encoded = encodeCanonicalCursor(cursor);
        expect(encoded).toBe(canonicalEncoding(cursor));
        expect(decodeCanonicalCursor(encoded, MAXIMUM_LENGTH)).toEqual(cursor);
      }),
      { numRuns: 200, seed: 20261212 },
    );
  });

  it('accepts exactly one spelling of each cursor: any other JSON text or base64url spelling of it is refused', () => {
    fc.assert(
      fc.property(
        cursorArb.chain((cursor) => fc.tuple(fc.constant(cursor), jsonVariantArb(cursor).chain((json) => (
          fc.tuple(fc.constant(json), base64VariantArb(Buffer.from(json, 'utf8')))
        )))),
        ([cursor, [, spelling]]) => {
          const canonical = canonicalEncoding(cursor);
          let decoded: unknown;
          let refused = false;
          try {
            decoded = decodeCanonicalCursor(spelling, MAXIMUM_LENGTH);
          } catch {
            refused = true;
          }

          if (spelling === canonical) {
            expect(refused).toBe(false);
            expect(decoded).toEqual(cursor);
          } else {
            expect(refused).toBe(true);
          }
        },
      ),
      { numRuns: 300, seed: 20261213 },
    );
  });

  it('never accepts a string unless re-encoding its cursor reproduces that string', () => {
    const base64urlish = fc.stringMatching(/^[A-Za-z0-9_\-=+/ ]{1,200}$/u);
    fc.assert(
      fc.property(fc.oneof(base64urlish, cursorArb.map(canonicalEncoding).chain((encoded) => (
        fc.tuple(fc.nat(encoded.length), fc.constantFrom(...BASE64URL_ALPHABET), fc.boolean()).map(([at, character, insert]) => (
          `${encoded.slice(0, at)}${character}${encoded.slice(at + (insert ? 0 : 1))}`
        ))
      ))), (value) => {
        let decoded: unknown;
        try {
          decoded = decodeCanonicalCursor(value, MAXIMUM_LENGTH);
        } catch {
          return;
        }
        expect(encodeCanonicalCursor(decoded)).toBe(value);
      }),
      { numRuns: 300, seed: 20261214 },
    );
  });
});
