import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { holds, overlap } from '../art/ground';
import { presence } from '../life/living';
import type { Frame } from './look';

/** How much shows of a scene that is so many 亿里 wide where it can be read, and 0 while a view shows nothing of its ground or a flight only passes it. */
export const inSight = ({ look: { scale, ground }, passing }: Pick<Frame, 'look' | 'passing'>, area: Extent, wide: number) => (passing || !overlap(ground, area) ? 0 : presence(scale * wide));

export type WalkFrame = Pick<Frame, 'look' | 'clock' | 'moving' | 'passing'>;

/** Wait for a steady view of the meeting place. Once the walkers appear they can be followed along the path. */
export function watchPath(at: Point, path: Extent, wait: number, ready: () => boolean, { every = Infinity, width = 4.7 } = {}) {
  let began: number | undefined;
  return (frame: WalkFrame) => {
    const { look, clock, moving } = frame;
    const amount = inSight(frame, path, width);
    if (!amount) {
      began = undefined;
      return;
    }
    const time = (began === undefined ? 0 : (clock - began) % every) - wait;
    if (time >= 0) return { time, amount };
    if (moving || amount < .5 || !holds(look.ground, at)) began = undefined;
    else if (began === undefined && ready()) began = clock;
  };
}
