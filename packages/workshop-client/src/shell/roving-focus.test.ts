import { describe, expect, it } from 'vitest';

import { resolveRovingFocusIndex } from './roving-focus';

describe('resolveRovingFocusIndex', () => {
  it('wraps orientation-specific arrows and supports Home/End', () => {
    expect(resolveRovingFocusIndex('ArrowRight', 2, 3, 'horizontal')).toBe(0);
    expect(resolveRovingFocusIndex('ArrowLeft', 0, 3, 'horizontal')).toBe(2);
    expect(resolveRovingFocusIndex('ArrowDown', 2, 3, 'vertical')).toBe(0);
    expect(resolveRovingFocusIndex('ArrowUp', 0, 3, 'vertical')).toBe(2);
    expect(resolveRovingFocusIndex('Home', 2, 3, 'horizontal')).toBe(0);
    expect(resolveRovingFocusIndex('End', 0, 3, 'vertical')).toBe(2);
  });

  it('ignores unsupported keys, axes, and invalid collections', () => {
    expect(resolveRovingFocusIndex('ArrowDown', 1, 3, 'horizontal')).toBeNull();
    expect(resolveRovingFocusIndex('ArrowLeft', 1, 3, 'vertical')).toBeNull();
    expect(resolveRovingFocusIndex('Enter', 1, 3, 'both')).toBeNull();
    expect(resolveRovingFocusIndex('Home', 0, 0, 'both')).toBeNull();
  });
});
