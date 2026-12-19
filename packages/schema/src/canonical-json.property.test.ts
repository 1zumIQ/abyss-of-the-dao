import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  decodeCanonicalBase64,
  decodeCanonicalBase64Url,
  encodeBase64Url,
} from '@daoyuan/schema/base64';
import {
  assertStrictJson,
  canonicalJsonByteLength,
  canonicalJsonEquals,
  canonicalizeJson,
  canonicalizeParsedJson,
  matchesCanonicalJsonText,
  matchesParsedCanonicalJsonBytes,
  encodeCanonicalJsonBytes,
  safeCanonicalJsonEquals,
} from '@daoyuan/schema/canonical-json';
import { isWellFormedUnicode } from '@daoyuan/schema/text';

const wellFormedStringArb = fc
  .oneof(
    fc.string({ maxLength: 32 }),
    fc.constantFrom(
      '',
      '__proto__',
      'constructor',
      'toString',
      'hasOwnProperty',
      '\u0000',
      '\b\t\n\f\r"\\',
      '\uE000',
      '\u{10000}',
      '\u{1F600}',
      '道渊·林雪',
    ),
  )
  .filter(isWellFormedUnicode);

const strictJsonValueArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.constant(null),
    fc.boolean(),
    fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => (Object.is(n, -0) ? 0 : n)),
    fc.integer(),
    wellFormedStringArb,
    fc.array(tie('value'), { maxLength: 6 }),
    fc
      .array(fc.tuple(wellFormedStringArb, tie('value')), { maxLength: 8 })
      .map((entries) => {
        const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
        for (const [key, value] of entries) record[key] = value;
        return record;
      }),
  ),
})).value;

function permuteKeysDeep(value: unknown, seed: number): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => permuteKeysDeep(item, seed + index + 1));
  }
  if (typeof value !== 'object' || value === null) return value;
  const keys = Object.keys(value);
  const rotated = keys.length > 0
    ? [...keys.slice(seed % keys.length), ...keys.slice(0, seed % keys.length)].reverse()
    : keys;
  const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of rotated) {
    record[key] = permuteKeysDeep((value as Record<string, unknown>)[key], seed + 7);
  }
  return record;
}

/**
 * One small structural edit somewhere inside `value`: the kinds of difference
 * an equality shortcut can miss (a changed leaf, a type swap between values
 * that look alike, an added or removed member, a longer array).
 */
function mutateDeep(value: unknown, seed: number): unknown {
  const pick = seed % 7;
  if (Array.isArray(value)) {
    if (value.length > 0 && pick < 4) {
      const index = seed % value.length;
      return value.map((item, i) => (i === index ? mutateDeep(item, Math.floor(seed / 7) + 1) : item));
    }
    return pick % 2 === 0 ? [...value, null] : value.slice(0, -1).concat(value.length === 0 ? [0] : []);
  }
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value);
    const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of keys) record[key] = (value as Record<string, unknown>)[key];
    if (keys.length > 0 && pick < 4) {
      const key = keys[seed % keys.length]!;
      record[key] = mutateDeep(record[key], Math.floor(seed / 7) + 1);
    } else if (keys.length > 0 && pick === 4) {
      delete record[keys[seed % keys.length]!];
    } else {
      record[`k${seed % 3}`] = seed % 2 === 0 ? null : [];
    }
    return record;
  }
  const swaps: readonly unknown[] = [null, false, true, 0, '0', '', [], {}, 1, -1, 'null'];
  const replacement = swaps[seed % swaps.length];
  return Object.is(replacement, value) || replacement === value ? swaps[(seed + 1) % swaps.length] : replacement;
}

describe('RFC 8785 canonical JSON & canonical base64', () => {
  it('reports two strict JSON values equal exactly when their canonical serializations are equal', () => {
    const pairArb = fc.oneof(
      fc.tuple(strictJsonValueArb, strictJsonValueArb),
      fc.tuple(strictJsonValueArb, fc.nat(10_000)).map(([value, seed]) => [value, mutateDeep(value, seed)] as const),
      fc.tuple(strictJsonValueArb, fc.nat(97)).map(([value, seed]) => [value, permuteKeysDeep(value, seed)] as const),
    );
    fc.assert(
      fc.property(pairArb, ([left, right]) => {
        const expected = canonicalizeJson(left) === canonicalizeJson(right);
        expect(canonicalJsonEquals(left, right)).toBe(expected);
        expect(canonicalJsonEquals(right, left)).toBe(expected);
        expect(safeCanonicalJsonEquals(left, right)).toBe(expected);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });

  it('measures and compares values that share one subtree in several places like their serialized copies', () => {
    fc.assert(
      fc.property(strictJsonValueArb, fc.nat(10_000), (shared, seed) => {
        // The same object reached twice is a DAG, not a cycle: still strict JSON.
        const dag = [shared, { left: shared, right: [shared] }];
        const copy = JSON.parse(JSON.stringify(dag)) as unknown;
        const canonical = canonicalizeJson(dag);

        expect(canonicalizeJson(copy)).toBe(canonical);
        expect(canonicalJsonByteLength(dag)).toBe(Buffer.byteLength(canonical, 'utf8'));
        expect(canonicalJsonEquals(dag, copy)).toBe(true);
        const mutated = [shared, { left: shared, right: [mutateDeep(shared, seed)] }];
        expect(canonicalJsonEquals(dag, mutated)).toBe(canonicalizeJson(mutated) === canonical);
      }),
      { numRuns: 150, seed: 20261209 },
    );
  });

  it('exhaustively verifies all 65,536 single UTF-16 code units (63,488 valid, 2,048 lone surrogates rejected)', () => {
    for (let unit = 0; unit <= 0xffff; unit += 1) {
      const sample = String.fromCharCode(unit);
      if (unit >= 0xd800 && unit <= 0xdfff) {
        expect(isWellFormedUnicode(sample)).toBe(false);
        expect(() => canonicalizeJson(sample)).toThrow(TypeError);
        expect(() => canonicalizeParsedJson(sample)).toThrow(TypeError);
        expect(() => canonicalJsonByteLength(sample)).toThrow(TypeError);
      } else {
        expect(isWellFormedUnicode(sample)).toBe(true);
        const expected = JSON.stringify(sample);
        expect(canonicalizeJson(sample)).toBe(expected);
        expect(canonicalizeParsedJson(sample)).toBe(expected);
        expect(canonicalJsonByteLength(sample)).toBe(Buffer.byteLength(expected, 'utf8'));
      }
    }
  });

  it('guarantees key-order invariance, parse idempotence, exact UTF-8 byte length, and equality equivalence', () => {
    fc.assert(
      fc.property(strictJsonValueArb, fc.nat(97), (value, rotationSeed) => {
        const canonical = canonicalizeJson(value);
        const permuted = permuteKeysDeep(value, rotationSeed);
        const parsed = JSON.parse(canonical) as unknown;

        expect(canonicalizeJson(permuted)).toBe(canonical);
        expect(canonicalizeParsedJson(parsed)).toBe(canonical);
        expect(canonicalizeJson(parsed)).toBe(canonical);
        expect(canonicalJsonByteLength(value)).toBe(Buffer.byteLength(canonical, 'utf8'));
        expect(canonicalJsonEquals(value, permuted)).toBe(true);
        expect(safeCanonicalJsonEquals(value, permuted)).toBe(true);
        expect(() => assertStrictJson(value)).not.toThrow();
      }),
      { numRuns: 200, seed: 20261206 },
    );
  });

  it('matches long JSON strings across plain runs and canonical escapes', () => {
    const padding = '雪'.repeat(16_385);
    const part = fc.oneof(wellFormedStringArb, fc.constantFrom('\n', '"', '\\', '\0', 'a'.repeat(64)));
    fc.assert(
      fc.property(fc.array(part, { maxLength: 50 }), parts => {
        const value = [padding, padding + parts.join('') + '\t', padding + '😀'];
        const text = JSON.stringify(value);
        const bytes = new TextEncoder().encode(text);
        expect(Buffer.from(encodeCanonicalJsonBytes(value)).equals(bytes)).toBe(true);
        expect(matchesParsedCanonicalJsonBytes(value, bytes)).toBe(true);
        bytes[bytes.length - 2]! ^= 1;
        expect(matchesParsedCanonicalJsonBytes(value, bytes)).toBe(false);
        expect(matchesCanonicalJsonText(value, text)).toBe(true);
        expect(matchesCanonicalJsonText(value, text.replaceAll('\\t', '\\u0009'))).toBe(false);
        expect(matchesCanonicalJsonText(value, JSON.stringify([...value.slice(0, 2), padding + '😁']))).toBe(false);
      }),
      { numRuns: 100, seed: 20261215 },
    );
  });

  it('matches densely escaped long strings exactly as their only canonical spelling', () => {
    const dense = '\n中'.repeat(8_200);
    const part = fc.constantFrom('\n', '中', '"', '\\', '\u0001', '\t', 'a', '😀', '/', 'x'.repeat(70));
    const spelling = fc.constantFrom('\\', '\\u000a', '\\n', 'n', '"', '\n', '中', '\\"', '\\/', '');
    fc.assert(
      fc.property(
        fc.array(part, { maxLength: 400 }), fc.array(part, { maxLength: 40 }), fc.nat(), fc.nat({ max: 2 }), spelling,
        (parts, short, at, removed, inserted) => {
          const value = [dense + parts.join(''), parts.join('') + dense, short.join('')];
          const text = JSON.stringify(value);
          const index = at % text.length;
          const edited = text.slice(0, index) + inserted + text.slice(index + removed);
          expect(matchesCanonicalJsonText(value, text)).toBe(true);
          expect(matchesCanonicalJsonText(value, edited)).toBe(edited === text);
        },
      ),
      { numRuns: 300, seed: 20261219 },
    );
  });

  it('rejects non-finite numbers, sparse arrays, getters, circular graphs, and lone surrogates without invoking getters', () => {
    let getterInvoked = false;
    const withGetter = Object.defineProperty({}, 'x', {
      enumerable: true,
      get() {
        getterInvoked = true;
        return 1;
      },
    });
    expect(() => canonicalizeJson(withGetter)).toThrow(TypeError);
    expect(safeCanonicalJsonEquals(withGetter, { x: 1 })).toBe(false);
    expect(getterInvoked).toBe(false);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalizeJson(cyclic)).toThrow(TypeError);
    expect(safeCanonicalJsonEquals(cyclic, {})).toBe(false);

    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => canonicalizeJson(nonFinite)).toThrow(TypeError);
      expect(safeCanonicalJsonEquals(nonFinite, 0)).toBe(false);
    }

    const sparse = new Array<number>(2);
    sparse[1] = 1;
    expect(() => canonicalizeJson(sparse)).toThrow(TypeError);
  });

  it('proves canonical Base64URL and standard Base64 round-trip bijection and rejects non-canonical trailing bits', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 192 }), (bytes) => {
        const encodedUrl = encodeBase64Url(bytes);
        expect(decodeCanonicalBase64Url(encodedUrl)).toEqual(bytes);

        const encodedStd = Buffer.from(bytes).toString('base64');
        expect(decodeCanonicalBase64(encodedStd)).toEqual(bytes);

        // Non-canonical trailing padding bits when byteLength % 3 !== 0 must be rejected.
        if (bytes.length % 3 !== 0 && encodedUrl.length > 0) {
          const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
          const lastIdx = alphabet.indexOf(encodedUrl[encodedUrl.length - 1]!);
          const flippedLast = alphabet[lastIdx ^ 1]!;
          const nonCanonical = `${encodedUrl.slice(0, -1)}${flippedLast}`;
          expect(decodeCanonicalBase64Url(nonCanonical)).toBeNull();
        }
      }),
      { numRuns: 200, seed: 20261207 },
    );
  });
});
