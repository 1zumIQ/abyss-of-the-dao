import { describe, expect, it } from 'vitest';

import { isPlainPrimaryClick } from './plain-primary-click';

const plain = { altKey: false, button: 0, ctrlKey: false, defaultPrevented: false, metaKey: false, shiftKey: false };

describe('isPlainPrimaryClick', () => {
  it('lets a link take over an unmodified primary click', () => {
    expect(isPlainPrimaryClick(plain)).toBe(true);
  });

  it.each([
    { altKey: true },
    { button: 1 },
    { ctrlKey: true },
    { defaultPrevented: true },
    { metaKey: true },
    { shiftKey: true },
  ])('leaves the click to the browser with %o', (difference) => {
    expect(isPlainPrimaryClick({ ...plain, ...difference })).toBe(false);
  });
});
