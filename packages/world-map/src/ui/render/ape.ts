import { APE } from '../art/ape';
import { overlap } from '../art/ground';
import { APE_PICTURES } from '../art/pictures';
import { apeAt, stardust } from '../life/ape';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { cub, hand } = APE_PICTURES;
const FROM = APE.meantFrom / (APE.bounds[2] - APE.bounds[0]);

export function createApe({ quad, mesh, show, blank, surroundings }: Palette, still: boolean): Drawing {
  const attention = createEased();
  let sparks: Mesh | undefined;
  const visible = latest((look: Look) => smooth((look.view.scale / FROM - .76) / .24));
  return {
    draws: ['ape', 'star'],
    asleep: (look) => visible(look) && overlap(look.ground, APE.perch) ? [fitted(cub, look.scale, 2)] : [],
    needs: ({ awake, look }, stays) => stays || awake.ape !== undefined ? { pictures: [fitted(cub, look.scale, 2), fitted(hand, look.scale, 2)], waits: true } : undefined,
    paint(draw, { now, clock, look, pointed, awake: { ape: since = -1 } }) {
      const active = since >= 0;
      if (!visible(look) || !overlap(look.ground, active ? APE.valley : APE.perch)) return;
      const young = show(cub, now);
      if (!young) return;
      const arm = active ? show(hand, now) : undefined;
      const gaze = still ? 0 : attention(Number(pointed === 'ape' && !active), now, [340, EASE.soft]);
      const pose = apeAt(still ? 0 : clock, since, gaze);
      const opacity = paintOpacity(now - young.since) * visible(look);
      const area = areaOf(look, arm ? APE.valley : APE.perch);
      const origin = look.on(APE.foot);
      draw({
        pipeline: 'ape', mesh: quad, textures: { ...surroundings, picture: young.texture, hand: arm?.texture ?? blank },
        numbers: { area, opacity, origin, ...pose },
      });
      const stream = stardust(since);
      if (!stream) return;
      sparks ??= mesh({ row: 'corner', data: QUAD }, { row: 'star' });
      draw({
        pipeline: 'star', mesh: sparks, stream, textures: surroundings,
        numbers: { origin, hue: [1, .62, .23], second: [1, 1, 1], amount: opacity * .69, strength: .85, seed: 0, chase: [0, 0] },
      });
    },
  };
}
