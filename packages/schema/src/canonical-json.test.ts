import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

import {
  CanonicalJsonStringLengths,
  CanonicalJsonTexts,
  canonicalJsonByteLength,
  canonicalJsonEquals,
  canonicalizeJson,
  canonicalizeParsedJson,
  matchesCanonicalJsonText,
  encodeCanonicalJsonBytes,
  requireCanonicalJson,
} from '@daoyuan/schema/canonical-json';

describe('canonical JSON', () => {
  it('records only its own text of a deeply frozen value and reuses it', () => {
    const part = Object.freeze({ b: Object.freeze([1, 2]), a: 'x' });
    const shallow = Object.freeze({ b: [1, 2], a: 'x' });
    const texts = new CanonicalJsonTexts();
    expect(texts.record(part)).toBe('{"a":"x","b":[1,2]}');
    expect(texts.record(shallow)).toBe('{"a":"x","b":[1,2]}');
    expect(canonicalizeJson({ parts: [part, shallow] }, texts))
      .toBe(canonicalizeJson({ parts: [part, shallow] }));

    // The recorded part is copied; the shallowly frozen one was not recorded and is walked again.
    const walked = vi.spyOn(Object, 'getOwnPropertyDescriptor');
    try {
      requireCanonicalJson({ parts: [part, shallow] }, texts);
      const visited = walked.mock.calls.map(([target]) => target);
      expect(visited).not.toContain(part);
      expect(visited).toContain(shallow);
    } finally {
      walked.mockRestore();
    }
  });

  it('streams the same bytes across surrogate, escape and field boundaries', () => {
    const body = '雪'.repeat(16383) + '😀\n"\\\u0000'.repeat(8000);
    // An unescaped string of the same length must never mask the escapes in body.
    const value = { z: [body, 'x'.repeat(body.length), '界'.repeat(20_000), -0, 1e-12], a: { 2: false, 10: null } };
    const text = canonicalizeJson(value);
    const bytes = encodeCanonicalJsonBytes(value);
    expect(new TextDecoder().decode(bytes)).toBe(text);
    expect(matchesCanonicalJsonText(value, text)).toBe(true);
    expect(matchesCanonicalJsonText(value, text + ' ')).toBe(false);
    expect(matchesCanonicalJsonText(value, text.replace('\\n', '\\t'))).toBe(false);
    expect(matchesCanonicalJsonText(value, text.replace('\\n', '\\u000a'))).toBe(false);
    expect(matchesCanonicalJsonText(value, text.replace('😀', '\\ud83d\\ude00'))).toBe(false);
  });

  it.each([
    [null, 'null'],
    [true, 'true'],
    [false, 'false'],
    [-0, '0'],
    ['', '""'],
    ['\n\t\u0000"\\', '"\\n\\t\\u0000\\"\\\\"'],
    ['雪😀', '"雪😀"'],
  ])('preserves canonical bytes for the JSON root %j', (input, expected) => {
    expect(requireCanonicalJson(input)).toBe(expected);
  });

  it('reuses a large string length across passes only for exactly equal text', () => {
    const length = 20_000;
    // Equal UTF-16 lengths with different escaping or UTF-8 width.
    const bodies = ['x'.repeat(length), '\u0000'.repeat(length), 'é'.repeat(length), '😀'.repeat(length / 2),
      `${'雪'.repeat(length - 1)}\n`];
    const lengths = new CanonicalJsonStringLengths();
    for (let pass = 0; pass < 3; pass++) {
      lengths.nextPass();
      for (const value of [bodies, { reversed: [...bodies].reverse() }, ...bodies]) {
        expect(canonicalJsonByteLength(value, lengths)).toBe(canonicalJsonByteLength(value));
      }
    }
    // Equal text in another string.
    expect(canonicalJsonByteLength(['x'.repeat(length - 1) + 'x'], lengths)).toBe(length + 4);
    const malformed = `${'x'.repeat(length)}\ud800`;
    for (let pass = 0; pass < 2; pass++) {
      lengths.nextPass();
      expect(() => canonicalJsonByteLength([malformed], lengths)).toThrow(TypeError);
    }
  });

  it('scans large text once per pass and again after a pass without it', () => {
    const body = '雪'.repeat(40_000);
    const lengths = new CanonicalJsonStringLengths();
    const encodeInto = vi.spyOn(TextEncoder.prototype, 'encodeInto');
    const chunkScans = (value: unknown) => {
      encodeInto.mockClear();
      lengths.nextPass();
      canonicalJsonByteLength(value, lengths);
      return encodeInto.mock.calls.length;
    };
    try {
      // Three 16 Ki-unit chunks.
      expect(chunkScans([body, { body }])).toBe(3);
      expect(chunkScans({ body })).toBe(0);
      expect(chunkScans([])).toBe(0);
      expect(chunkScans([body])).toBe(3);
    } finally {
      encodeInto.mockRestore();
    }
  });

  it('reuses at most eight distinct same-length strings per pass and measures the rest again', () => {
    // Distinct prefixes, as in the #1331 four-package bodies, with unequal UTF-8 widths.
    const bodies = Array.from({ length: 10 }, (_, index) => (
      `${String(index).padStart(2, '0')}${(index % 2 ? '雪a' : '\n中').repeat(19_999)}`));
    const expected = canonicalJsonByteLength(bodies);
    const lengths = new CanonicalJsonStringLengths();
    const encodeInto = vi.spyOn(TextEncoder.prototype, 'encodeInto');
    try {
      for (const expectedScans of [30, 6]) {
        encodeInto.mockClear();
        lengths.nextPass();
        expect(canonicalJsonByteLength(bodies, lengths)).toBe(expected);
        // Three 16 Ki-unit chunks per body measured in this pass.
        expect(encodeInto).toHaveBeenCalledTimes(expectedScans);
      }
    } finally {
      encodeInto.mockRestore();
    }
  });

  it('canonicalizes parsed data including numeric keys, escaped text and negative zero', () => {
    const input: unknown = JSON.parse('{"2":["雪",-0],"10":{},"__proto__":true}');
    expect(canonicalizeParsedJson(input)).toBe('{"10":{},"2":["雪",0],"__proto__":true}');
  });

  it.each([
    ['{"x":"\\ud800"}', 'unpaired Unicode surrogate'],
    ['{"\\ud800":0}', 'unpaired Unicode surrogate in a key'],
    ['[1e999]', 'non-finite numbers'],
  ])('rejects invalid JCS values accepted by JSON.parse: %s', (text, reason) => {
    expect(() => canonicalizeParsedJson(JSON.parse(text))).toThrow(reason);
  });

  it('matches the RFC 8785 number serialization sample', () => {
    expect(requireCanonicalJson({
      numbers: [333333333.33333329, 1e+30, 4.5, 2e-3, 1e-27],
    })).toBe('{"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27]}');
  });

  it('sorts object keys by their UTF-16 code units', () => {
    const input = {
      '\u20ac': 'Euro Sign',
      '\r': 'Carriage Return',
      '\ufb33': 'Hebrew Letter Dalet With Dagesh',
      1: 'One',
      '\ud83d\ude00': 'Emoji: Grinning Face',
      '\u0080': 'Control',
      '\u00f6': 'Latin Small Letter O With Diaeresis',
    };

    expect(requireCanonicalJson(input)).toBe(
      '{"\\r":"Carriage Return","1":"One","\u0080":"Control",'
      + '"\u00f6":"Latin Small Letter O With Diaeresis","\u20ac":"Euro Sign",'
      + '"\ud83d\ude00":"Emoji: Grinning Face","\ufb33":"Hebrew Letter Dalet With Dagesh"}',
    );
  });

  it('rejects unpaired surrogates in values and keys', () => {
    expect(() => canonicalizeJson({ value: '\ud800' })).toThrow('unpaired Unicode surrogate');
    expect(() => canonicalizeJson({ ['\ud800']: true })).toThrow('in a key');
  });

  it('requires a JSON-representable root value', () => {
    expect(() => requireCanonicalJson(undefined)).toThrow(
      'Value cannot be represented as canonical JSON',
    );
  });

  it.each([
    ['Date', new Date('2026-07-19T00:00:00.000Z')],
    ['Map', new Map([['key', 'value']])],
    ['Set', new Set(['value'])],
    ['typed array', new Uint8Array([1, 2, 3])],
    ['class instance', new (class JsonLike { value = true; })()],
    ['BigInt', 1n],
    ['function', () => true],
    ['symbol', Symbol('value')],
    ['NaN', Number.NaN],
    ['positive infinity', Number.POSITIVE_INFINITY],
    ['negative infinity', Number.NEGATIVE_INFINITY],
    ['nested undefined', { value: undefined }],
  ])('rejects non-JSON input: %s', (_label, input) => {
    expect(() => canonicalizeJson(input)).toThrow(
      'Value cannot be represented as canonical JSON',
    );
  });

  it.each([
    ['primitives', [null, true, false, 0, -0, '']],
    ['empty containers', { array: [], object: {} }],
    ['escaped and control characters', '\b\f\r\v\n\t\u0000\u001f\u007f"\\'],
    ['two-, three- and four-byte characters', { 'é雪😀': ['é', '雪', '😀'] }],
    ['RFC 8785 numbers', [333333333.33333329, 1e+30, 4.5, 2e-3, 1e-27, -1.5]],
    ['repeated references', (() => {
      const shared = { value: '道渊' };
      return { left: shared, right: [shared] };
    })()],
  ])('counts the UTF-8 bytes of the canonical serialization of %s', (_label, input) => {
    expect(canonicalJsonByteLength(input))
      .toBe(new TextEncoder().encode(canonicalizeJson(input)).byteLength);
  });

  it('rejects non-JSON input when counting, without invoking accessors', () => {
    let getterCalled = false;
    const accessor = Object.defineProperty({}, 'value', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 1;
      },
    });

    expect(() => canonicalJsonByteLength({ value: undefined })).toThrow(
      'Value cannot be represented as canonical JSON',
    );
    expect(() => canonicalJsonByteLength(accessor)).toThrow('accessor properties');
    expect(getterCalled).toBe(false);
  });

  it('rejects cycles while allowing repeated acyclic references', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalizeJson(cyclic)).toThrow('circular references');

    const shared = { value: true };
    expect(requireCanonicalJson({ left: shared, right: shared })).toBe(
      '{"left":{"value":true},"right":{"value":true}}',
    );
  });

  it('rejects sparse arrays, custom properties, and symbol-keyed data', () => {
    const sparse = new Array<unknown>(2);
    sparse[1] = true;
    expect(() => canonicalizeJson(sparse)).toThrow('sparse arrays');

    const augmented: unknown[] = [];
    Object.assign(augmented, { metadata: true });
    expect(() => canonicalizeJson(augmented)).toThrow('custom array properties');

    expect(() => canonicalizeJson({ [Symbol('hidden')]: true })).toThrow(
      'symbol-keyed properties',
    );
  });

  it('rejects accessors without invoking them', () => {
    let getterCalled = false;
    const input = {};
    Object.defineProperty(input, 'value', {
      enumerable: true,
      get() {
        getterCalled = true;
        return true;
      },
    });

    expect(() => canonicalizeJson(input)).toThrow('accessor properties');
    expect(getterCalled).toBe(false);
  });

  it('accepts frozen and null-prototype JSON containers', () => {
    const input = Object.assign(Object.create(null) as Record<string, unknown>, {
      nested: Object.freeze([true, null]),
    });
    expect(requireCanonicalJson(Object.freeze(input))).toBe('{"nested":[true,null]}');
  });

  it('preserves JSON member names that object-cloning schemas treat specially', () => {
    const input = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(input, '__proto__', {
      enumerable: true,
      value: { safe: true },
    });
    Object.defineProperty(input, 'constructor', {
      enumerable: true,
      value: 'data',
    });

    expect(requireCanonicalJson(input)).toBe(
      '{"__proto__":{"safe":true},"constructor":"data"}',
    );
  });

  it('accepts cross-realm and structured-cloned plain JSON containers', () => {
    const crossRealm = runInNewContext(
      '({ object: { z: 1, a: true }, array: [3, null, "value"] })',
    ) as unknown;
    expect(requireCanonicalJson(crossRealm)).toBe(
      '{"array":[3,null,"value"],"object":{"a":true,"z":1}}',
    );

    const cloned = structuredClone({ object: { z: 1, a: true }, array: [3, null, 'value'] });
    expect(requireCanonicalJson(cloned)).toBe(
      '{"array":[3,null,"value"],"object":{"a":true,"z":1}}',
    );
  });

  it.each([
    [Object.prototype, { x: 1 }, 'class instances'],
    [Array.prototype, [1], 'array subclasses'],
  ] as const)('rechecks intrinsic serialization hooks between calls', (prototype, value, reason) => {
    canonicalizeJson(value);
    Object.defineProperty(prototype, 'toJSON', {
      configurable: true,
      get() { throw new Error('Serialization hook must not run'); },
    });
    try {
      expect(() => canonicalizeJson(value)).toThrow(reason);
    } finally {
      Reflect.deleteProperty(prototype, 'toJSON');
    }
  });

  it('still rejects cross-realm classes and custom serialization hooks', () => {
    const classInstance = runInNewContext('(new (class Value { constructor() { this.x = 1 } })())');
    const customToJson = runInNewContext('({ x: 1, toJSON() { return { x: 2 } } })');
    let inheritedHookCalled = false;
    const inheritedHook = Object.create({
      toJSON() {
        inheritedHookCalled = true;
        return { x: 2 };
      },
    }) as Record<string, unknown>;
    inheritedHook.x = 1;

    expect(() => canonicalizeJson(classInstance)).toThrow('class instances');
    expect(() => canonicalizeJson(customToJson)).toThrow(
      'Value cannot be represented as canonical JSON',
    );
    expect(() => canonicalizeJson(inheritedHook)).toThrow('class instances');
    expect(inheritedHookCalled).toBe(false);
  });

  it('rejects custom prototypes that spoof intrinsic constructor back-references', () => {
    const spoofObjectPrototype = Object.create(null) as Record<string, unknown>;
    const SpoofObject = function Object() {};
    SpoofObject.prototype = spoofObjectPrototype;
    Object.defineProperty(spoofObjectPrototype, 'constructor', {
      configurable: true,
      value: SpoofObject,
      writable: true,
    });
    const spoofObject = Object.create(spoofObjectPrototype) as Record<string, unknown>;
    spoofObject.value = true;

    const spoofArrayPrototype: unknown[] = [];
    Object.setPrototypeOf(spoofArrayPrototype, Object.prototype);
    const SpoofArray = function Array() {};
    SpoofArray.prototype = spoofArrayPrototype;
    Object.defineProperty(spoofArrayPrototype, 'constructor', {
      configurable: true,
      value: SpoofArray,
      writable: true,
    });
    const spoofArray: unknown[] = [];
    Object.setPrototypeOf(spoofArray, spoofArrayPrototype);

    expect(() => canonicalizeJson(spoofObject)).toThrow('class instances');
    expect(() => canonicalizeJson(spoofArray)).toThrow('array subclasses');
  });

  it('compares values by canonical bytes and throws on non-JSON input', () => {
    expect(canonicalJsonEquals({ b: [1, 2], a: '雪' }, { a: '雪', b: [1, 2] }))
      .toBe(true);
    expect(canonicalJsonEquals({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(() => canonicalJsonEquals({ value: undefined }, {})).toThrow(
      'Value cannot be represented as canonical JSON',
    );
    expect(() => canonicalJsonEquals({}, { value: '\ud800' })).toThrow(
      'unpaired Unicode surrogate',
    );
  });

  it.each([
    [-0, 0],
    [Object.assign(Object.create(null), { a: [0, '雪'] }), { a: [-0, '雪'] }],
    [runInNewContext('({ b: [true, null], a: 1 })'), { a: 1, b: [true, null] }],
    [{ a: 'a'.repeat(2_000_000), b: { z: 2, a: 1 } }, { b: { a: 1, z: 2 }, a: 'a'.repeat(2_000_000) }],
  ])('compares strict JSON without changing JCS equivalence', (left, right) => {
    expect(canonicalJsonEquals(left, right)).toBe(true);
    expect(requireCanonicalJson(left)).toBe(requireCanonicalJson(right));
  });

  it('distinguishes arrays from records and validates mismatching and identical trees', () => {
    expect(canonicalJsonEquals([], {})).toBe(false);
    expect(canonicalJsonEquals({ a: 1 }, { b: 1 })).toBe(false);
    const malformed = { first: false, later: undefined };
    expect(() => canonicalJsonEquals({ first: true }, malformed)).toThrow();
    expect(() => canonicalJsonEquals(malformed, malformed)).toThrow();
    const accessor = Object.defineProperty({}, 'value', {
      enumerable: true, get() { throw new Error('Accessor must not run'); },
    });
    expect(() => canonicalJsonEquals({}, accessor)).toThrow('accessor properties');
  });
});
