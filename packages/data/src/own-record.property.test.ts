import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { getOwnRecordValue, setOwnRecordValue } from './own-record';

/** Every name Object.prototype answers for, the class of keys a plain record lookup misreads. */
const OBJECT_PROTOTYPE_NAMES = [...new Set(['__proto__', ...Object.getOwnPropertyNames(Object.prototype)])];

const keyArb = fc.oneof(fc.constantFrom(...OBJECT_PROTOTYPE_NAMES), fc.string({ maxLength: 8 }));

describe('own record access', () => {
  it.each(OBJECT_PROTOTYPE_NAMES)('for every Object.prototype name, reads %s as absent until it is set as an own key', (key) => {
    const record: Record<string, number> = {};
    expect(getOwnRecordValue(record, key)).toBeUndefined();

    setOwnRecordValue(record, key, 7);

    expect(getOwnRecordValue(record, key)).toBe(7);
    expect(Object.keys(record)).toEqual([key]);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  });

  it('reads back the last value set for each key and keeps every key enumerable', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(keyArb, fc.integer()), { maxLength: 12 }), (writes) => {
        const record: Record<string, number> = {};
        const model = new Map<string, number>();
        for (const [key, value] of writes) {
          setOwnRecordValue(record, key, value);
          model.set(key, value);
        }
        expect(new Set(Object.keys(record))).toEqual(new Set(model.keys()));
        for (const [key, value] of model) expect(getOwnRecordValue(record, key)).toBe(value);
        expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
        expect(JSON.parse(JSON.stringify(record)) as unknown).toEqual(Object.fromEntries(model));
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });
});
