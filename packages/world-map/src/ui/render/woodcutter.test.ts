import { expect, it } from 'vitest';
import { FORD, WAIT } from '../life/woodcutter';
import { lookAt } from './look';
import { createWoodcutter } from './woodcutter';

it('waits for the view to settle, lets the reader follow the walker and resets on zooming out', () => {
  const texture = { release() {} };
  const { paint } = createWoodcutter({ mesh: () => ({ kind: 'mesh' }), ready: () => true }, { scene: texture, grainMap: texture, air: texture, front: texture });
  const at = (clock: number, moving = false, scale = 16) => {
    const look = lookAt({ east: FORD[0], north: FORD[1], scale }, { width: 960, height: 540, ratio: 1 });
    let shown = false;
    paint(() => { shown = true; }, { clock, moving, look, passing: false });
    return shown;
  };

  at(0);
  at(WAIT / 2, true);
  expect(at(WAIT + .1)).toBe(false);
  expect(at(2 * WAIT + .2)).toBe(true);
  expect(at(9, true)).toBe(true);
  expect(at(10, false, 1)).toBe(false);
  expect(at(11)).toBe(false);
});
