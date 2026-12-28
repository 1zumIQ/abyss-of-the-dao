import { overlap } from '../art/ground';
import { SUNSET_PICTURES } from '../art/pictures';
import { SUNSET } from '../art/sunset';
import { SUNSET_TIME } from '../life/sunset';
import { smooth } from '../math';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Frame, type Look } from './look';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';

const { ice, light } = SUNSET_PICTURES;
const [QUIET, AWAKE] = [[ice], [ice, light]] as const;

/** The cliff stays under the moving water and mist. Only the light in it goes over the scene. */
export function createSunset({ quad, rectangle, surroundings, blank, show }: Palette): Drawing {
  const attention = createEased();
  const frozen = createEased();
  const seenIn = latest((look: Look) => {
    const across = (SUNSET.bounds[2] - SUNSET.bounds[0]) * look.view.scale;
    const fade = smooth((across - 20) / (SUNSET.meantFrom - 20));
    return fade && overlap(look.ground, SUNSET.body) ? { area: areaOf(look, SUNSET.body), fade } : undefined;
  });
  const plateIn = latest(({ look, now }: Frame) => {
    const seen = seenIn(look);
    if (!seen) return undefined;
    const plate = show(ice, now);
    return plate && { texture: plate.texture, area: seen.area, opacity: seen.fade * paintOpacity(now - plate.since) };
  });
  return {
    draws: ['glacier', 'sunset'],
    asleep: (look) => seenIn(look) ? QUIET : [],
    needs({ look, awake: { sunset } }, stays) {
      if ((sunset === undefined && !stays) || !seenIn(look)) return undefined;
      return { pictures: AWAKE, waits: sunset !== undefined };
    },
    ground(draw, frame) {
      const plate = plateIn(frame);
      if (!plate) return;
      const { area, opacity, texture } = plate;
      draw({ pipeline: 'glacier', mesh: rectangle, numbers: { area, opacity }, textures: { picture: texture } });
    },
    paint(draw, frame) {
      const plate = plateIn(frame);
      if (!plate) return;
      const { now, pointed, awake: { sunset: since = -1 } } = frame;
      const gaze = attention(Number(pointed === 'sunset' && since < 0), now, [650, EASE.soft]);
      // Let the bay stay cold on the way back. Only afterwards does a faint image freeze into the ice again.
      const held = frozen(Number(since < SUNSET_TIME.thaw), now, [4300, EASE.written]);
      if (since >= SUNSET_TIME.cold) return;
      const sheet = since > 0 ? show(light, now) : undefined;
      draw({
        pipeline: 'sunset', mesh: quad, textures: { ...surroundings, picture: sheet?.texture ?? blank },
        numbers: { area: plate.area, opacity: plate.opacity, gaze, since, held },
      });
    },
  };
}
