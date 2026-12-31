import type { Point } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { LAMPS, LIGHT_SPAN, MARKET } from '../art/market';
import { MARKET_PICTURES } from '../art/pictures';
import { FIRST_GUEST, FIRST_STEP, lampAt, marketLight, nearMarket, portersAt } from '../life/market';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { latest, type Frame, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import type { Draw } from './recorder';

/** The market answers a hand without a press. It borrows neither the camera nor the map's choice of a place. */
export function createMarket({ device, show, still, discover }: Palette) {
  let mesh: Mesh | undefined;
  const inView = latest(({ scale, ground }: Look) => {
    const light = marketLight(scale);
    if (!light || !overlap(ground, MARKET)) return undefined;
    return {
      light, steps: still ? 0 : smooth((scale - 1.8) / 1.35),
      lamps: fitted(MARKET_PICTURES.lamps, scale), porters: fitted(MARKET_PICTURES.porters, scale),
    };
  });
  let rested: number | undefined;
  let quiet = 0;
  /** A hand held over the hollow keeps it dark. */
  let startled = -Infinity;
  let scale = 0;

  return {
    needs({ look, moving, passing, clock }: Frame) {
      ({ scale } = look);
      const seen = passing ? undefined : inView(look);
      // Who comes back later has not put them out.
      if (!seen) startled = -Infinity;
      // A hand may follow them once they are on their way.
      if (!seen?.steps || (moving && quiet < FIRST_STEP)) rested = undefined;
      else rested ??= clock;
      quiet = rested === undefined ? 0 : clock - Math.max(startled, rested);
      if (!seen) return undefined;
      return { pictures: quiet > FIRST_STEP - 1.4 ? [seen.lamps, seen.porters] : [seen.lamps] };
    },
    approach(spot: Point, clock: number) {
      if (still || !nearMarket(spot, scale)) return false;
      startled = clock;
      return true;
    },
    paint(draw: Draw, { look, now, clock, passing }: Frame) {
      const seen = passing ? undefined : inView(look);
      if (!seen) return;
      const lit = show(seen.lamps, now);
      if (!lit) return;
      mesh ??= device.mesh({ row: 'corner', data: QUAD }, { row: 'market' });
      const strength = seen.light * paintOpacity(now - lit.since);
      const side = LIGHT_SPAN * look.scale;
      const lights = LAMPS.flatMap((at, index) => {
        const amount = strength * (still ? 1 : lampAt(index, clock - startled, clock));
        if (!amount) return [];
        const [x, y] = look.on(at);
        return [x - side / 2, y + side / 2, side, -side, index, -1, amount, 1];
      });
      if (lights.length) draw({ pipeline: 'market', mesh, stream: Float32Array.from(lights), numbers: {}, textures: { picture: lit.texture } });

      if (quiet < FIRST_STEP) return;
      const walking = show(seen.porters, now);
      if (!walking) return;
      const visible = seen.steps * paintOpacity(now - walking.since);
      // The lamps went out before, and those who come now are close enough to be seen.
      if (Number.isFinite(startled) && visible > .5 && quiet > FIRST_GUEST) discover();
      const feet = portersAt(quiet).flatMap(({ foot, size, shown, column, row, right, warmth }) => {
        const [x, y] = look.on(foot);
        const tall = size * look.scale;
        const across = right ? -tall : tall;
        return [x - across / 2, y + tall * .86, across, -tall, column, row, shown * visible, warmth];
      });
      draw({ pipeline: 'market', mesh, stream: Float32Array.from(feet), numbers: {}, textures: { picture: walking.texture } });
    },
  } satisfies Drawing;
}
