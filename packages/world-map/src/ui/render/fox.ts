import { FOX } from '../art/fox';
import { overlap } from '../art/ground';
import { FOX_PICTURES } from '../art/pictures';
import { PLACE_MOTES } from '../life/atmosphere';
import { foxAt, foxIn, petalsAt } from '../life/fox';
import { smooth } from '../math';
import { fitted } from './contents';
import { SHAPES } from './contract';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { cub, action } = FOX_PICTURES;
const { hue, second = hue, shape } = PLACE_MOTES[FOX.place];

/** A reader sees the little fox from the lake. */
export function createFox({ quad, mesh, show }: Palette, still: boolean): Drawing {
  const visible = latest((look: Look) => {
    const strength = foxIn(look.ground, look.view.scale);
    if (!strength) return undefined;
    const small = fitted(cub, look.scale, 3);
    return { area: areaOf(look, FOX.body), strength, small, pictures: overlap(look.ground, FOX.bounds) ? [small] : [] };
  });
  let petals: Mesh | undefined;
  return {
    draws: ['fox', 'peach'],
    asleep: (look) => visible(look)?.pictures ?? [],
    needs({ look, awake }, stays) {
      return (stays || awake.fox !== undefined) && visible(look) ? { pictures: [fitted(action, look.scale, 3)], waits: true } : undefined;
    },
    paint(draw, { look, clock, now, pointed, awake: { fox: since = -1 } }) {
      const seen = visible(look);
      if (!seen) return;
      const { area, strength, small } = seen;
      const drawings = since > 0 ? show(action, now) : undefined;
      const ink = drawings ?? show(small, now);
      if (!ink) return;
      const t = drawings ? since : -1;
      const pose = still ? [...FOX.feet, 0, 0] : foxAt(t, clock, pointed === 'fox');
      const spray = petalsAt(t);
      const flash = spray[3] * smooth(1 - Math.abs(spray[2]) / .29);
      const opacity = strength * (drawings ? 1 : paintOpacity(now - ink.since));
      const scatter = (behind: number) => {
        if (spray[2] < (spray[3] ? -.62 : 0) || spray[2] > 1.32) return;
        petals ??= mesh({ row: 'corner', data: QUAD }, seedsOf(64, 90));
        draw({ pipeline: 'peach', mesh: petals, numbers: { area, opacity, spray, behind, hue, second, shape: SHAPES[shape][1], solid: .92, soft: .18 }, textures: {} });
      };
      if (spray[3]) scatter(1);
      draw({ pipeline: 'fox', mesh: quad, numbers: { area, opacity, pose, close: Number(t >= 0), flash }, textures: { picture: ink.texture } });
      scatter(0);
    },
  };
}
