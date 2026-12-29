import { afterEach, expect, it, vi } from 'vitest';
import { SAID } from '../art/legend';
import { sayingsOf } from '../messages';
import { drawLegend } from './legend';

afterEach(() => { vi.unstubAllGlobals(); });

it.each(['en', 'zh'] as const)('gives everything that the login says in %s a place of its own on the sheet', (locale) => {
  const canvas = { width: 0, height: 0, getContext: () => context };
  /** Every sign is as wide as it is large. */
  const context = {
    canvas, font: '', fillStyle: '', fillRect() {}, fillText() {},
    measureText(text: string) {
      const size = Number.parseInt(/\d+(?=px)/.exec(this.font)?.[0] ?? '', 10);
      return { width: text.length * size, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.1 };
    },
  };
  vi.stubGlobal('document', { createElement: () => canvas });
  const { cells } = drawLegend(sayingsOf(locale), { plain: 'sans-serif', serif: 'serif' }, 900);
  expect([...cells.keys()]).toEqual(SAID);
  const places = [...cells.values()];
  for (const [index, { x, y, width, height }] of places.entries()) {
    expect(x + width).toBeLessThanOrEqual(canvas.width);
    expect(y + height).toBeLessThanOrEqual(canvas.height);
    for (const other of places.slice(index + 1)) {
      expect(x + width <= other.x || other.x + other.width <= x || y + height <= other.y || other.y + other.height <= y).toBe(true);
    }
  }
});
