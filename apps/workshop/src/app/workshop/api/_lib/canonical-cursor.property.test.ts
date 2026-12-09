import { Buffer } from 'node:buffer';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { reviewDecisionsCursorSchemaV1, reviewQueueCursorSchemaV1 } from '@daoyuan/review/domain';

import { decodeCanonicalCursor, encodeCanonicalCursor } from './canonical-cursor';

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const twoDigits = (max: number, min = 0) => fc.integer({ min, max }).map((value) => String(value).padStart(2, '0'));
/** RFC 3339 timestamps with a `Z` or numeric offset and an optional fraction, as the cursor schemas accept them. */
const timestampArb = fc.tuple(
  fc.integer({ min: 1970, max: 2099 }),
  twoDigits(12, 1),
  twoDigits(28, 1),
  twoDigits(23),
  twoDigits(59),
  twoDigits(59),
  fc.option(fc.stringMatching(/^[0-9]{1,9}$/u), { nil: undefined }),
  fc.oneof(fc.constant('Z'), fc.tuple(fc.constantFrom('+', '-'), twoDigits(14), fc.constantFrom('00', '30', '45'))
    .map(([sign, hours, minutes]) => `${sign}${hours}:${minutes}`)),
).map(([year, month, day, hour, minute, second, fraction, offset]) => (
  `${year}-${month}-${day}T${hour}:${minute}:${second}${fraction === undefined ? '' : `.${fraction}`}${offset}`
));

const queueCursorArb = fc.record({
  submittedAt: timestampArb,
  submissionId: fc.uuid({ version: 7 }),
}).filter((cursor) => reviewQueueCursorSchemaV1.safeParse(cursor).success);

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
  it('decodes every encoded review queue and decisions cursor back to itself, as the independent canonical form', () => {
    fc.assert(
      fc.property(queueCursorArb, fc.uuid({ version: 7 }), (queueCursor, decisionId) => {
        const encodedQueue = encodeCanonicalCursor(queueCursor, reviewQueueCursorSchemaV1);
        expect(encodedQueue).toBe(canonicalEncoding(queueCursor));
        expect(decodeCanonicalCursor(encodedQueue, reviewQueueCursorSchemaV1)).toEqual(queueCursor);

        const decisionsCursor = { decidedAt: queueCursor.submittedAt, decisionId };
        const encodedDecisions = encodeCanonicalCursor(decisionsCursor, reviewDecisionsCursorSchemaV1);
        expect(encodedDecisions).toBe(canonicalEncoding(decisionsCursor));
        expect(decodeCanonicalCursor(encodedDecisions, reviewDecisionsCursorSchemaV1)).toEqual(decisionsCursor);
      }),
      { numRuns: 200, seed: 20261212 },
    );
  });

  it('accepts exactly one spelling of each cursor: any other JSON text or base64url spelling of it is refused', () => {
    fc.assert(
      fc.property(
        queueCursorArb.chain((cursor) => fc.tuple(fc.constant(cursor), jsonVariantArb(cursor).chain((json) => (
          fc.tuple(fc.constant(json), base64VariantArb(Buffer.from(json, 'utf8')))
        )))),
        ([cursor, [, spelling]]) => {
          const canonical = canonicalEncoding(cursor);
          let decoded: unknown;
          let refused = false;
          try {
            decoded = decodeCanonicalCursor(spelling, reviewQueueCursorSchemaV1);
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
      fc.property(fc.oneof(base64urlish, queueCursorArb.map(canonicalEncoding).chain((encoded) => (
        fc.tuple(fc.nat(encoded.length), fc.constantFrom(...BASE64URL_ALPHABET), fc.boolean()).map(([at, character, insert]) => (
          `${encoded.slice(0, at)}${character}${encoded.slice(at + (insert ? 0 : 1))}`
        ))
      ))), (value) => {
        let decoded: Readonly<{ submittedAt: string; submissionId: string }>;
        try {
          decoded = decodeCanonicalCursor(value, reviewQueueCursorSchemaV1);
        } catch {
          return;
        }
        expect(canonicalEncoding(decoded)).toBe(value);
      }),
      { numRuns: 300, seed: 20261214 },
    );
  });
});
