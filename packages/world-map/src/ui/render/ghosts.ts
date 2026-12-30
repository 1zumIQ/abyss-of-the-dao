import { GHOST_SHEET, GHOSTS, GHOSTS_PICTURE } from '../art/ghosts';
import { ghostsOf } from '../life/ghosts';
import { circle } from '../life/living';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { visibleAmount } from './living-layers';
import { latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import { lengthOf } from './pipelines';

const bank = circle(GHOSTS.way);
const width = lengthOf('ghost');

/** The procession starts when its sheet reaches the map. Its reflection is drawn in the same pass. */
export function createGhosts({ mesh, show, surroundings: { grainMap, motion } }: Palette): Drawing {
  const visible = latest((look: Look) => visibleAmount(look, bank.at, bank.radius + GHOSTS.height, GHOSTS.height));
  let passing: ReturnType<typeof ghostsOf> | undefined;
  let walkers: Mesh | undefined;
  let stream: Float32Array | undefined;
  return {
    asleep: (look) => visible(look) ? [GHOSTS_PICTURE] : [],
    paint(draw, { clock, now, look }) {
      const amount = visible(look);
      if (!amount) return;
      const sheet = show(GHOSTS_PICTURE, now);
      if (!sheet) return;
      passing ??= ghostsOf(GHOSTS);
      const ghosts = passing(clock - sheet.clock);
      walkers ??= mesh({ row: 'corner', data: QUAD }, { row: 'ghost' });
      stream ??= new Float32Array(ghosts.length * width);
      for (const [i, { at, size, pose, step, shown }] of ghosts.entries()) {
        const [x, y] = look.on(at);
        stream.set([x, y, size * look.scale, shown, GHOST_SHEET.rows.indexOf(pose), step], i * width);
      }
      draw({
        pipeline: 'ghosts', mesh: walkers, stream, textures: { picture: sheet.texture, grainMap, motion },
        numbers: { opacity: amount * paintOpacity(now - sheet.since) },
      });
    },
  };
}
