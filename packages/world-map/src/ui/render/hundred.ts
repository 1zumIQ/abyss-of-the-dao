import { overlap } from '../art/ground';
import { HUNDRED } from '../art/hundred';
import { HUNDRED_PICTURE } from '../art/pictures';
import { createHundredStars } from '../life/hundred';
import { smooth } from '../math';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';

const { body, bounds, meantFrom, tip } = HUNDRED;
const CLOSE = { pictures: [HUNDRED_PICTURE], waits: true } as const;

/** A handful of the tower's own stars, then the room behind them, both behind the falling snow. */
export function createHundred({ mesh, quad, show, surroundings }: Palette): Drawing {
  const attention = createEased();
  let stars: Mesh | undefined;
  let at: ReturnType<typeof createHundredStars> | undefined;
  return {
    draws: ['hundred', 'star'],
    needs: ({ awake }, stays) => stays || awake.hundred !== undefined ? CLOSE : undefined,
    paint(draw, { look, now, pointed, awake: { hundred: since = -1 } }) {
      const near = (bounds[2] - bounds[0]) * look.view.scale / meantFrom;
      const amount = smooth((near - .79) / .33);
      if (!amount || !overlap(look.ground, body)) return;
      const gaze = attention(Number(pointed === 'hundred'), now, [470, EASE.soft]);
      const origin = look.on(tip);
      const room = since > 0 ? show(HUNDRED_PICTURE, now) : undefined;
      if (room) draw({
        pipeline: 'hundred', mesh: quad, textures: { ...surroundings, picture: room.texture },
        numbers: { area: areaOf(look, body), origin, since, opacity: amount },
      });
      stars ??= mesh({ row: 'corner', data: QUAD }, { row: 'star' });
      at ??= createHundredStars();
      const stream = at(since, gaze, look.view.scale);
      if (stream.length) draw({
        pipeline: 'star', mesh: stars, stream, textures: surroundings,
        numbers: { origin, hue: [.65, .74, 1], second: [1, 1, 1], amount, strength: 1.25 + gaze, seed: 0, chase: [0, 0] },
      });
    },
  };
}
