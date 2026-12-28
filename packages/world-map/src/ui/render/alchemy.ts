import { ALCHEMY } from '../art/alchemy';
import { overlap } from '../art/ground';
import { ALCHEMY_PICTURES } from '../art/pictures';
import { ALCHEMY_TIME, discipleAt, roofAt } from '../life/alchemy';
import { chance, smooth } from '../math';
import { MOVING_FROM } from './contents';
import type { Mesh } from './device';
import { createEased, EASE } from './eased';
import { areaOf, latest, type Look } from './look';
import { QUAD } from './meshes';
import type { Palette, WonderPainter } from './painter';
import { paintOpacity } from './pictures';

const { house, close, action } = ALCHEMY_PICTURES;
// The small inset is already sized for the approach. Keep it through the flight so zooming never decodes it again.
const [QUIET, AWAKE, LEAVING] = [[house], [close, action], [close]] as const;

/** A single little alchemy house. The tiles show it from afar. Up close an inset resolves the smoke hole, the steps and the flagstones in front of it. */
export function createAlchemy({ mesh, quad, surroundings: { grainMap }, blank, show }: Palette, still: boolean): WonderPainter {
  const attention = createEased();
  let cinders: Mesh | undefined;
  const seenIn = latest((look: Look) => {
    const fade = smooth((house.units * look.view.scale - MOVING_FROM) / 10);
    return fade && overlap(look.ground, ALCHEMY.body) ? { area: areaOf(look, ALCHEMY.body), fade } : undefined;
  });
  return {
    draws: ['alchemy', 'cinders'],
    asleep: (look) => seenIn(look) ? QUIET : [],
    needs({ look, awake: { alchemy: since } }, stays) {
      if ((since === undefined && !stays) || !seenIn(look)) return undefined;
      cinders ??= mesh({ row: 'corner', data: QUAD }, { row: 'seed', data: Float32Array.from({ length: 58 * 4 }, (_, i) => chance(i, 19)) });
      return { pictures: since !== undefined && since >= ALCHEMY_TIME.inside ? LEAVING : AWAKE, waits: since !== undefined };
    },
    paint(draw, { look, now, pointed, awake: { alchemy: since = -1 } }) {
      const seen = seenIn(look);
      if (!seen) return;
      const base = (since > 0 ? show(close, now) : undefined) ?? show(house, now);
      if (!base) return;
      const { area, fade } = seen;
      const opacity = fade * (since > 0 ? 1 : paintOpacity(now - base.since));
      draw({ pipeline: 'inset', mesh: quad, textures: { picture: base.texture }, numbers: { area, opacity } });
      if (still) return;
      const gaze = attention(Number(pointed === 'alchemy'), now, [520, EASE.soft]);
      const sheet = since >= 0 && since < ALCHEMY_TIME.inside ? show(action, now) : undefined;
      draw({
        pipeline: 'alchemy', mesh: quad, textures: { picture: sheet?.texture ?? blank, grainMap },
        numbers: { area, opacity, gaze, since, roof: roofAt(since), disciple: discipleAt(since) ?? [0, 0, 0, -1] },
      });
      const age = since - ALCHEMY_TIME.burst;
      if (cinders && age > 0 && age < 1.28) draw({ pipeline: 'cinders', mesh: cinders, numbers: { area, age, opacity }, textures: {} });
    },
  };
}
