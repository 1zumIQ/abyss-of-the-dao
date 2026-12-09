import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { openingMemoryJsonSchema, openingMemoryMessageJsonSchema } from './memory-json';

const MAX_DEPTH = 64;
// Keys JSON keeps as own data properties, including ones that name Object.prototype members.
const keyArb = fc.oneof(fc.string({ maxLength: 6 }), fc.constantFrom('__proto__', 'constructor', 'toString', 'toJSON'));
const dateArb = fc.date({ min: new Date(-8.64e15), max: new Date(8.64e15), noInvalidDate: true });

/** Values Tavern keeps in chat memory and saves with JSON.stringify: optional fields and native dates included. */
const { memory: memoryArb } = fc.letrec((tie) => ({
  memory: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.constant(null),
    fc.boolean(),
    fc.string({ maxLength: 8 }),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.constant(undefined),
    dateArb,
    fc.array(tie('memory'), { maxLength: 4 }),
    fc.dictionary(keyArb, tie('memory'), { maxKeys: 4, noNullPrototype: true }),
  ),
}));

/** The same values with a custom toJSON hook, as Quick Reply links carry. */
const hostOnlyArb = fc.tuple(memoryArb, memoryArb).map(([inner, sibling]) => ({
  link: { toJSON: () => ({ inner }) },
  sibling,
}));

function nest(depth: number): unknown {
  let value: unknown = 0;
  for (let level = 0; level < depth; level += 1) value = [value];
  return value;
}

/**
 * The bytes the host persists with JSON.stringify. Compared as text: a key named
 * `constructor` would otherwise confuse a structural matcher's type check.
 */
function persisted(value: unknown): string | undefined {
  return JSON.stringify(value);
}

describe('opening memory JSON', () => {
  it('projects chat memory exactly as the host JSON persists it', () => {
    fc.assert(
      fc.property(memoryArb.filter((value) => value !== undefined), (value) => {
        for (const schema of [openingMemoryJsonSchema, openingMemoryMessageJsonSchema]) {
          const parsed = schema.safeParse(value);
          expect(parsed.success).toBe(true);
          expect(JSON.stringify(parsed.data)).toBe(persisted(value));
        }
      }),
      { numRuns: 300, seed: 20261229 },
    );
  });

  it('runs custom toJSON hooks for host metadata but rejects them in chat messages', () => {
    fc.assert(
      fc.property(hostOnlyArb, (value) => {
        expect(JSON.stringify(openingMemoryJsonSchema.parse(value))).toBe(persisted(value));
        expect(openingMemoryMessageJsonSchema.safeParse(value).success).toBe(false);
      }),
      { numRuns: 100, seed: 20261230 },
    );
  });

  it('accepts a value shared by several fields, which JSON writes once per field', () => {
    fc.assert(
      fc.property(memoryArb.filter((value) => typeof value === 'object' && value !== null), (shared) => {
        const value = { left: shared, right: [shared, shared] };
        expect(JSON.stringify(openingMemoryJsonSchema.parse(value))).toBe(persisted(value));
      }),
      { numRuns: 100, seed: 20261231 },
    );
  });

  it('rejects any value holding a non-finite number, a bigint, a symbol or a function where JSON would keep it', () => {
    const poisonArb = fc.constantFrom<unknown>(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1n, Symbol('x'), () => 1);
    fc.assert(
      fc.property(memoryArb, poisonArb, fc.constantFrom('array', 'object', 'root'), (value, poison, placement) => {
        const input = placement === 'root' ? poison : placement === 'array' ? [value, poison] : { value, poison };
        expect(openingMemoryJsonSchema.safeParse(input).success).toBe(false);
        expect(openingMemoryMessageJsonSchema.safeParse(input).success).toBe(false);
      }),
      { numRuns: 100, seed: 20261232 },
    );
  });

  it('for every nesting depth up to 80, accepts exactly the depths within the limit', () => {
    for (let depth = 0; depth <= 80; depth += 1) {
      expect(openingMemoryJsonSchema.safeParse(nest(depth)).success, String(depth)).toBe(depth <= MAX_DEPTH);
    }
  });

  it('never throws, whatever the input', () => {
    fc.assert(
      fc.property(fc.anything({ withDate: true, withMap: true, withSet: true, withBigInt: true, withTypedArray: true, withSparseArray: true, withNullPrototype: true }), (value) => {
        expect(() => openingMemoryJsonSchema.safeParse(value)).not.toThrow();
        expect(() => openingMemoryMessageJsonSchema.safeParse(value)).not.toThrow();
      }),
      { numRuns: 200, seed: 20261233 },
    );
  });
});
