import { FEATHER, onBend } from '../art/feather';
import { overlap } from '../art/ground';
import { FEATHER_PICTURES } from '../art/pictures';
import { FINEST_LEVEL, scaleOf } from '../art/scroll';
import { featherAt } from '../life/feather';
import { smooth, TURN } from '../math';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf } from './look';
import type { Palette } from './painter';

const DEEP = { pictures: Object.values(FEATHER_PICTURES), waits: true } as const;
const { bend, abyss, sage } = FEATHER_PICTURES;
const origin = onBend(0, 0);
const across = FEATHER.bounds[2] - FEATHER.bounds[0];
const fine = scaleOf(FINEST_LEVEL);

export function createFeather({ quad, blank, show, surroundings: { grainMap } }: Palette): Drawing {
  const attention = createEased();
  let [turn, last] = [0, 0];
  return {
    draws: ['feather'],
    needs: ({ awake }, stays) => stays || awake.feather !== undefined ? DEEP : undefined,
    paint(draw, { look, now, clock, pointed, awake: { feather: since = -1 } }) {
      // Taking the camera back can leave it much closer than the tiles. Keep the bank we already have at that scale.
      const close = smooth((look.scale - fine) / (2 * fine));
      const bounds = since > 0 || close ? FEATHER.bend : FEATHER.eddy;
      if (!overlap(look.ground, bounds)) return;
      const opacity = smooth((look.view.scale * across / FEATHER.meantFrom - .57) / .43);
      if (!opacity) return;
      const gaze = attention(Number(pointed === 'feather'), now, [530, EASE.soft]);
      if (since <= 0) turn = (turn + Math.min(.08, clock - last) * gaze * 1.21) % TURN;
      last = clock;
      const bank = since > 0 || close ? show(bend, now) : undefined;
      const water = since > 0 ? show(abyss, now) : undefined;
      const figure = since > 0 ? show(sage, now) : undefined;
      draw({
        pipeline: 'feather', mesh: quad,
        textures: { grainMap, home: bank?.texture ?? blank, picture: water?.texture ?? blank, curtain: figure?.texture ?? blank },
        numbers: { area: areaOf(look, bounds), origin: look.on(origin), opacity, since, gaze, close: bank ? close : 0, ...featherAt(clock, since, turn) },
      });
    },
  };
}
