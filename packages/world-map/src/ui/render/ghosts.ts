import { GHOST_SHEET, GHOSTS, GHOSTS_PICTURE } from '../art/ghosts';
import { holds } from '../art/ground';
import { ghostsOf, lastRunFrom } from '../life/ghosts';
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
export function createGhosts({ mesh, show, surroundings: { grainMap, motion }, discover }: Palette): Drawing {
  const visible = latest((look: Look) => visibleAmount(look, bank.at, bank.radius + GHOSTS.height, GHOSTS.height));
  let passing: ReturnType<typeof ghostsOf> | undefined;
  /** Since when the reader has had the middle of the bank before their eyes, on the clock of the walkers. The ferry shows no more than its end. */
  let watched: number | undefined;
  let walkers: Mesh | undefined;
  let stream: Float32Array | undefined;
  return {
    asleep: (look) => visible(look) ? [GHOSTS_PICTURE] : [],
    paint(draw, { clock, now, look, passing: flown }) {
      const amount = visible(look);
      const attends = amount >= .5 && !flown && holds(look.ground, bank.at);
      if (!attends) watched = undefined;
      if (!amount) return;
      const sheet = show(GHOSTS_PICTURE, now);
      if (!sheet) return;
      passing ??= ghostsOf(GHOSTS);
      const age = clock - sheet.clock;
      const ghosts = passing(age);
      if (attends) watched ??= age;
      if (watched !== undefined && lastRunFrom(age) >= watched) discover();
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
