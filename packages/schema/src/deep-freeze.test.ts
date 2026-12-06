import { describe, expect, it } from 'vitest';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';

describe('deepFreeze', () => {
  it('preserves identity and freezes objects and arrays in a cyclic graph', () => {
    const children: object[] = [];
    const root = { children };
    children.push(root);
    expect(deepFreeze(root)).toBe(root);
    expect(Object.isFrozen(root)).toBe(true);
    expect(Object.isFrozen(children)).toBe(true);
    expect(deepFreeze(null)).toBeNull();
    expect(deepFreeze(42)).toBe(42);
  });

  it('leaves binary views and the children of already-frozen objects alone', () => {
    const bytes = new Uint8Array(4);
    const view = new DataView(bytes.buffer);
    const frozen = Object.freeze({ child: {} });
    deepFreeze({ bytes, view, frozen });
    expect(Object.isFrozen(bytes)).toBe(false);
    expect(Object.isFrozen(view)).toBe(false);
    expect(Object.isFrozen(frozen.child)).toBe(false);
  });
});
