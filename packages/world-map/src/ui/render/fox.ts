import { FOX } from '../art/fox';
import { overlap } from '../art/ground';
import { FOX_PICTURES } from '../art/pictures';
import { PLACE_MOTES } from '../life/atmosphere';
import { foxAt, FOX_COURSE, foxIn, petalsAt } from '../life/fox';
import { chance, smooth } from '../math';
import { fitted } from './contents';
import { SHAPES } from './contract';
import type { Mesh } from './device';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette, WonderPainter } from './painter';
import { paintOpacity } from './pictures';

const { cub, terrace, action } = FOX_PICTURES;
const CLOSE = { pictures: [action, terrace], waits: true };
const { hue, second = hue, shape } = PLACE_MOTES[FOX.place];

/** A reader sees the little fox from the lake. Only a closer look resolves the paving and the individual blossoms. */
export function createFox({ quad, mesh, show }: Palette, still: boolean): WonderPainter {
  const visible = latest((look: Look) => {
    const strength = foxIn(look.ground, look.view.scale);
    if (!strength) return undefined;
    // A drag can leave the camera closer than the finest tile allows a wheel to go.
    const detail = smooth((look.scale - 18) / 10);
    const small = fitted(cub, look.scale, 3);
    const pictures = overlap(look.ground, FOX.bounds) ? [small] : [];
    if (detail) pictures.push(terrace);
    return { area: areaOf(look, FOX.body), strength, detail, small, pictures };
  });
  let petals: Mesh | undefined;
  return {
    draws: ['fox', 'peach'],
    asleep: (look) => visible(look)?.pictures ?? [],
    needs({ look, awake }, stays) {
      return (stays || awake.fox !== undefined) && visible(look) ? CLOSE : undefined;
    },
    paint(draw, { look, clock, now, pointed, awake: { fox: since = -1 } }) {
      const seen = visible(look);
      if (!seen) return;
      const { area, strength, detail, small } = seen;
      const paving = detail || since > 0 ? show(terrace, now) : undefined;
      if (paving) {
        const shot = smooth(since / .9) * smooth((FOX_COURSE.lasts() - since) / 1.28);
        const opacity = strength * Math.max(shot, detail * paintOpacity(now - paving.since));
        draw({ pipeline: 'inset', mesh: quad, numbers: { area, opacity }, textures: { picture: paving.texture } });
      }
      const drawings = paving && since > 0 ? show(action, now) : undefined;
      const ink = drawings ?? show(small, now);
      if (!ink) return;
      const t = drawings ? since : -1;
      const pose = still ? [...FOX.feet, 0, 0] : foxAt(t, clock, pointed === 'fox');
      const spray = petalsAt(t);
      const flash = spray[3] * smooth(1 - Math.abs(spray[2]) / .29);
      const opacity = strength * (drawings ? 1 : paintOpacity(now - ink.since));
      const scatter = (behind: number) => {
        if (spray[2] < (spray[3] ? -.62 : 0) || spray[2] > 1.32) return;
        petals ??= mesh({ row: 'corner', data: QUAD }, { row: 'seed', data: Float32Array.from({ length: 64 * 4 }, (_, i) => chance(i, 90)) });
        draw({ pipeline: 'peach', mesh: petals, numbers: { area, opacity, spray, behind, hue, second, shape: SHAPES[shape][1], solid: .92, soft: .18 }, textures: {} });
      };
      if (spray[3]) scatter(1);
      draw({ pipeline: 'fox', mesh: quad, numbers: { area, opacity, pose, close: Number(t >= 0), flash }, textures: { picture: ink.texture } });
      scatter(0);
    },
  };
}
