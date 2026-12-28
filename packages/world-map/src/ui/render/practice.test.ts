import { expect, it } from 'vitest';
import { SHEETS } from '../art/index';
import { lookAt } from './look';
import { createPractice } from './practice';

it('keeps the first attempt for a close look at the ledge and starts it again after zooming away', () => {
  const texture = { release() {} };
  const { paint } = createPractice({ mesh: () => ({ kind: 'mesh' }), ready: () => true }, { scene: texture, grainMap: texture, air: texture, front: texture });
  const peak = SHEETS.filter(({ key }) => key === 'cutouts/shushan').map((sheet) => ({ sheet, settled: 1 }));
  const view = (scale: number) => lookAt({ east: -700, north: -375, scale }, { width: 960, height: 540, ratio: 1 });
  const [near, far] = [view(16), view(1)];
  const at = (clock: number, look = near, moving = false) => {
    let strokes: Float32Array | undefined;
    paint(({ stream }) => { strokes = stream?.slice(); }, { clock, look, moving, passing: false }, peak);
    return strokes;
  };

  expect(at(60, near, true)).toBeUndefined();
  at(65);
  const first = at(67);
  expect(first).toBeDefined();
  expect(at(71, near, true)).toBeDefined();
  expect(at(72, far)).toBeUndefined();
  at(78);
  expect(at(80)).toEqual(first);
});
