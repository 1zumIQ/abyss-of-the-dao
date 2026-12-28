import { DESK } from '../art/desk';
import { overlap } from '../art/ground';
import { EFFECTS_PICTURE } from '../art/index';
import { DESK_PICTURES } from '../art/pictures';
import { deskAt, nearestTo } from '../life/desk';
import { smooth } from '../math';
import { fitted } from './contents';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, scaleOver, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { body, sea, bounds, meantFrom } = DESK;
const { hand, table } = DESK_PICTURES;

/** One brush on the paper, one mark in the sea. Either may be just out of sight. */
export function createDesk({ quad, show, blank, surroundings: { grainMap } }: Palette, still: boolean): Drawing {
  const attention = createEased();
  let paused: number | undefined;
  // Hold the current dip even while the drawings load. Start the next one with the brush above clean paper.
  let opened = 0;
  const visible = latest((look: Look) => {
    const near = look.view.scale * (bounds[2] - bounds[0]) / meantFrom;
    // Let the table come into view just before the brush can be touched.
    const amount = smooth((near - .84) / .16);
    return { amount, table: amount && overlap(look.ground, body), island: !still && amount && overlap(look.ground, sea) };
  });
  return {
    draws: ['desk', 'inkIsland'],
    asleep(look) {
      const here = visible(look);
      return here.island || here.table ? [fitted(table, look.scale, 3)] : [];
    },
    needs({ awake, clock, look }, stays) {
      if (awake.desk === undefined) paused = undefined;
      else {
        paused ??= clock - opened;
        if (awake.desk > 0) opened = clock;
      }
      if (!stays && awake.desk === undefined) return undefined;
      const close = scaleOver(look, nearestTo(look.width / look.height));
      return { pictures: [fitted(table, close), fitted(hand, close)], waits: true };
    },
    paint(draw, { look, now, clock, pointed, awake: { desk: since = -1 } }, _laid, rush) {
      const here = visible(look);
      if (!here.table && !here.island) return;
      const picture = show(table, now);
      if (!picture) return;
      const { pen, wet, ring, roll, palm, well, ink, binding } = deskAt(still ? 0 : paused ?? clock - opened, since);
      const opacity = here.amount * paintOpacity(now - picture.since);
      const textures = { picture: picture.texture, grainMap };
      if (here.island && wet) draw({
        pipeline: 'inkIsland', mesh: quad, textures: { ...textures, regions: show(EFFECTS_PICTURE, now)?.texture ?? blank },
        numbers: { area: areaOf(look, sea), opacity, wet, ring, rush },
      });
      if (!here.table) return;
      const gaze = still ? 0 : attention(Number(pointed === 'desk' && since < 0), now, [300, EASE.soft]);
      const home = since > 0 ? show(hand, now)?.texture : undefined;
      draw({
        pipeline: 'desk', mesh: quad, textures: { ...textures, home: home ?? blank },
        numbers: { area: areaOf(look, body), opacity, pen, wet, roll, palm, well, ink, binding, gaze },
      });
    },
  };
}
