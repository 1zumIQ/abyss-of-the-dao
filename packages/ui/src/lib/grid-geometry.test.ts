import { describe, expect, it } from 'vitest';

import { resolveGridGeometry } from './grid-geometry';

describe('grid geometry', () => {
  it('fills the width with as many minimum-width cards as fit', () => {
    expect(resolveGridGeometry({ width: 1248, cardMinPx: 178, gapPx: 16 })).toEqual({
      columns: 6,
      columnWidth: 194.66666666666666,
    });
  });
});
