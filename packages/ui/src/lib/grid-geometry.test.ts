import { describe, expect, it } from 'vitest';

import { resolveGridGeometry } from './grid-geometry';

describe('grid geometry', () => {
  it('fills the width with as many minimum-width cards as fit', () => {
    expect(resolveGridGeometry({ width: 1248, cardMinPx: 178, gapPx: 16 })).toEqual({
      columns: 6,
      columnWidth: 194.66666666666666,
    });
  });

  it('keeps at least one column when the width is narrower than one card', () => {
    expect(resolveGridGeometry({ width: 120, cardMinPx: 178, gapPx: 16 })).toEqual({
      columns: 1,
      columnWidth: 120,
    });
  });

  it('takes an explicit column count instead of dividing the width', () => {
    expect(resolveGridGeometry({ width: 390, cardMinPx: 240, gapPx: 12, fixedColumns: 2 })).toEqual({
      columns: 2,
      columnWidth: 189,
    });
  });

  it('widens the cards instead of adding a column past the cap', () => {
    // 1920px of frame fits 7 columns of 14rem; the directory stops at 5.
    expect(resolveGridGeometry({ width: 1856, cardMinPx: 224, gapPx: 16, maxColumns: 5 })).toEqual({
      columns: 5,
      columnWidth: 358.4,
    });
    expect(resolveGridGeometry({ width: 960, cardMinPx: 224, gapPx: 16, maxColumns: 5 })).toEqual({
      columns: 4,
      columnWidth: 228,
    });
  });
});
