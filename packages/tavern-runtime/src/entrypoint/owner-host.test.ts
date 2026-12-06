import { describe, expect, it } from 'vitest';

import { samePersistedHostValue } from './owner-host';

/**
 * The script writer's last check compares SillyTavern's loaded card with the
 * stored card in this form, so it pins exactly which in-memory values count
 * as equal to their stored JSON.
 */
describe('host values as SillyTavern stores them', () => {
  const sparse: unknown[] = [];
  sparse[0] = 1;
  sparse[2] = 3;
  const cyclic: Record<string, unknown> = { value: 1 };
  cyclic.self = cyclic;

  it.each([
    ['negative zero', { value: -0 }, { value: 0 }],
    ['an infinite number', { value: [Number.POSITIVE_INFINITY] }, { value: [null] }],
    ['a Date', { value: new Date(0) }, { value: '1970-01-01T00:00:00.000Z' }],
    ['a nested sparse array', { value: [sparse] }, { value: [[1, null, 3]] }],
    ['an undefined member', { kept: 1, value: undefined }, { kept: 1 }],
    ['a function member and element', { kept: 1, run: () => 1, list: [() => 1] }, { kept: 1, list: [null] }],
    ['a primitive wrapper', { value: Object(2) as unknown }, { value: 2 }],
    ['a toJSON given its key', { value: { toJSON: (key: string) => key } }, { value: 'value' }],
  ])('equates %s with its stored JSON', (_case, loaded, stored) => {
    expect(samePersistedHostValue(loaded, stored)).toBe(true);
  });

  it.each([
    ['a different value', { value: 1 }, { value: 2 }],
    ['a stored member the loaded value lacks', { kept: 1 }, { kept: 1, value: null }],
    ['a value JSON cannot hold', { value: 1n }, { value: 1 }],
    ['a cyclic value', cyclic, { value: 1, self: { value: 1 } }],
    ['nothing JSON can hold', undefined, undefined],
    ['an array and an object', [1], { 0: 1 }],
  ])('tells apart %s', (_case, loaded, stored) => {
    expect(samePersistedHostValue(loaded, stored)).toBe(false);
  });
});
