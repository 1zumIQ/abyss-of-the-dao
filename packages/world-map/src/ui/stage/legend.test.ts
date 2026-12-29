import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Bitmap } from '../../../testing/map';
import { sayingsOf } from '../messages';
import type { Legend } from './contract';
import { createLegend, drawLegend } from './legend';

const FACES = { plain: 'sans-serif', serif: 'serif' };
const clock = { current: makeTestRunner() };
/** Every canvas of the page, on which a sign is as wide as it is large. */
let canvases: { width: number; height: number }[] = [];

beforeEach(() => {
  [clock.current, canvases] = [makeTestRunner(), []];
  vi.stubGlobal('document', {
    fonts: { load: () => Promise.resolve([]) },
    createElement() {
      const canvas = { width: 0, height: 0, getContext: () => context };
      const context = {
        canvas, font: '', fillStyle: '', fillRect() {}, fillText() {},
        measureText(text: string) {
          const size = Number.parseInt(/\d+(?=px)/.exec(this.font)?.[0] ?? '', 10);
          return { width: text.length * size, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.1 };
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await clock.current.dispose();
});

it.each([['en', ['destination']], ['zh', ['touch', 'sight', 'hearing', 'taste', 'smell', 'language', 'destination']]] as const)('gives what the login cannot write by itself in %s a place of its own on the sheet', (locale, said) => {
  const cells = drawLegend(sayingsOf(locale), FACES, 900)?.cells ?? new Map<string, never>();
  expect([...cells.keys()]).toEqual(said);
  const places = [...cells.values()];
  for (const [index, { x, y, width, height }] of places.entries()) {
    expect(x + width).toBeLessThanOrEqual(canvases[0].width);
    expect(y + height).toBeLessThanOrEqual(canvases[0].height);
    for (const other of places.slice(index + 1)) {
      expect(x + width <= other.x || other.x + other.width <= x || y + height <= other.y || other.y + other.height <= y).toBe(true);
    }
  }
});

it('never has an older language take the place of a newer one, however late its sheet is there', async () => {
  const made: (() => void)[] = [];
  vi.stubGlobal('createImageBitmap', ({ width }: HTMLCanvasElement) => new Promise((done) => { made.push(() => { done(new Bitmap(width)); }); }));
  const got: Legend[] = [];
  const life = createLifetime(clock.current.runner);
  const legend = createLegend(life, (written) => { got.push(written); });
  for (const [index, locale] of (['zh', 'en'] as const).entries()) {
    legend.write(sayingsOf(locale), FACES, 900);
    await clock.current.advance('1 second');
    await vi.waitFor(() => { expect(made).toHaveLength(index + 1); });
  }
  made[1]();
  await vi.waitFor(() => { expect(got).toHaveLength(1); });
  made[0]();
  await clock.current.advance('1 second');
  expect(got.map(({ lines }) => lines.get('touch'))).toEqual([sayingsOf('en').touch]);
  life.close();
});

it('is written once for a window that is dragged to another size, as large as that is in the end', async () => {
  vi.stubGlobal('createImageBitmap', ({ width }: HTMLCanvasElement) => Promise.resolve(new Bitmap(width)));
  const got: Legend[] = [];
  const life = createLifetime(clock.current.runner);
  const legend = createLegend(life, (written) => { got.push(written); });
  for (const short of [900, 930, 960, 1000]) {
    legend.write(sayingsOf('zh'), FACES, short);
    await clock.current.advance('16 millis');
  }
  await clock.current.advance('1 second');
  await vi.waitFor(() => { expect(got).toHaveLength(1); });
  expect(canvases).toHaveLength(1);
  expect(got[0].cells).toEqual(drawLegend(sayingsOf('zh'), FACES, 1000)?.cells);
  life.close();
});
