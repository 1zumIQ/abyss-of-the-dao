import { overlap } from '../art/ground';
import type { Picture } from '../art/index';
import { LAMPS, LIGHT_SPAN, MARKET } from '../art/market';
import { MARKET_PICTURES } from '../art/pictures';
import { FIRST_STEP, lampAt, marketLight, portersAt } from '../life/market';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Device, Mesh } from './device';
import { latest, type Frame, type Look } from './look';
import { QUAD } from './meshes';
import { paintOpacity, type Pictures } from './pictures';
import type { Draw } from './recorder';

/** The market answers a hand without a press. It borrows neither the camera nor the map's choice of a place. */
export function createMarket(device: Pick<Device, 'mesh'>, show: Pictures['show'], still: boolean) {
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

  return {
    ask({ look, moving, passing, clock, unwatched }: Frame, wanted: Picture[]) {
      const seen = passing ? undefined : inView(look);
      // A hand may follow them once they are on their way.
      if (!seen?.steps || (moving && quiet < FIRST_STEP)) rested = undefined;
      else rested ??= clock;
      quiet = rested === undefined ? 0 : Math.min(unwatched, clock - rested);
      if (!seen) return;
      wanted.push(seen.lamps);
      if (quiet > FIRST_STEP - 1.4) wanted.push(seen.porters);
    },
    paint(draw: Draw, { look, now, clock, unwatched, passing }: Frame) {
      const seen = passing ? undefined : inView(look);
      if (!seen) return;
      const lit = show(seen.lamps, now);
      if (!lit) return;
      mesh ??= device.mesh({ row: 'corner', data: QUAD }, { row: 'market' });
      const strength = seen.light * paintOpacity(now - lit.since);
      const side = LIGHT_SPAN * look.scale;
      const lights = LAMPS.flatMap((at, index) => {
        const amount = strength * (still ? 1 : lampAt(index, unwatched, clock));
        if (!amount) return [];
        const [x, y] = look.on(at);
        return [x - side / 2, y + side / 2, side, -side, index, -1, amount, 1];
      });
      if (lights.length) draw({ pipeline: 'market', mesh, stream: Float32Array.from(lights), numbers: {}, textures: { picture: lit.texture } });

      if (quiet < FIRST_STEP) return;
      const walking = show(seen.porters, now);
      if (!walking) return;
      const visible = seen.steps * paintOpacity(now - walking.since);
      const feet = portersAt(quiet).flatMap(({ foot, size, shown, column, row, right, warmth }) => {
        const [x, y] = look.on(foot);
        const tall = size * look.scale;
        const across = right ? -tall : tall;
        return [x - across / 2, y + tall * .86, across, -tall, column, row, shown * visible, warmth];
      });
      draw({ pipeline: 'market', mesh, stream: Float32Array.from(feet), numbers: {}, textures: { picture: walking.texture } });
    },
  };
}
