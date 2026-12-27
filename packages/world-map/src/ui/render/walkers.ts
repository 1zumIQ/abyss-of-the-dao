import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { holds, overlap } from '../art/ground';
import { presence } from '../life/living';
import type { Frame } from './look';

export type WalkFrame = Pick<Frame, 'look' | 'clock' | 'moving' | 'passing'>;

/** Wait for a steady view of the meeting place. Once the walkers appear they can be followed along the path. */
export function watchPath(at: Point, path: Extent, wait: number, ready: () => boolean, { every = Infinity, width = 4.7 } = {}) {
  let began: number | undefined;
  return ({ look, clock, moving, passing }: WalkFrame) => {
    const amount = presence(look.scale * width);
    if (!amount || passing || !overlap(look.ground, path)) {
      began = undefined;
      return;
    }
    const time = (began === undefined ? 0 : (clock - began) % every) - wait;
    if (time >= 0) return { time, amount };
    if (moving || amount < .5 || !holds(look.ground, at)) began = undefined;
    else if (began === undefined && ready()) began = clock;
  };
}
