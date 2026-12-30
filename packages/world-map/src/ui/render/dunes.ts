import { tileAt } from '../art/index';
import { FINEST_LEVEL } from '../art/scroll';
import { createDunes, RIDGE, RIDGE_READS } from '../life/dunes';
import type { Hand } from '../life/interaction';
import { presence } from '../life/living';
import type { Drawing } from './encounter';
import { areaOf, type Frame } from './look';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { inSight } from './walkers';

/** The white star in the galaxy of 无垠沙海镜像. The same tile goes on under the near bank even when the pit is out of view. */
const GALAXY = [-1520.95, -183.3] as const;

/** The southern lip of the mirror, whose sand a hand brushes aside from the sky under it. */
export function createSandbank({ device, quad, surroundings, show, discover }: Palette) {
  const dunes = createDunes();
  let amount = 0;
  let open: Readonly<{ banks: Float32Array; sky: NonNullable<ReturnType<typeof tileAt>> }> | undefined;
  /** Whether the reader has seen the stars and stayed since. */
  let revealed = false;
  return {
    needs(frame: Frame) {
      amount = inSight(frame, RIDGE, RIDGE_READS);
      if (amount) device.ready('dunes');
      else revealed = false;
      // The sand settles while nobody looks as well.
      const banks = dunes.at(frame.clock, frame.seconds);
      if (!banks && revealed) {
        revealed = false;
        discover();
      }
      const sky = amount && banks ? tileAt(frame.changed, FINEST_LEVEL, ...GALAXY) : undefined;
      open = banks && sky ? { banks, sky } : undefined;
      return { pictures: sky ? [sky] : [] };
    },
    brush({ at, spot, scale, ratio, held, clock }: Hand) {
      if (presence(scale * ratio * RIDGE_READS)) dunes.move(at, spot, scale, held, clock);
      else dunes.leave();
    },
    lift: dunes.leave,
    paint(draw: Draw, { look, now }: Frame) {
      const stars = open && show(open.sky, now);
      if (!open || !stars || !device.ready('dunes')) return;
      revealed ||= dunes.bared;
      const { banks, sky: { west, north, units } } = open;
      draw({
        pipeline: 'dunes', mesh: quad, textures: { ...surroundings, picture: stars.texture },
        numbers: { area: areaOf(look, RIDGE), amount, banks, sky: [(GALAXY[0] - west) / units, (north - GALAXY[1]) / units, 1 / units] },
      });
    },
  } satisfies Drawing;
}
