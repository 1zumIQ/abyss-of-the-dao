import { FALLS, onFalls } from '../art/falls';
import { overlap, under } from '../art/ground';
import { FALLS_ROCK } from '../art/pictures';
import { FINEST_LEVEL, scaleOf } from '../art/scroll';
import { FALL_TIME } from '../life/falls';
import { chance, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf } from './look';
import type { Palette } from './painter';

const ORIGIN = onFalls(0, 0);
const GLINT = under([onFalls(-124, -56), onFalls(92, 56)]);
const PIXEL = 1 / scaleOf(FINEST_LEVEL);
const ROCK = { pictures: [FALLS_ROCK], waits: true } as const;

/** Droplets flung by the blade, the last threads at the lip, then the two fans that fly off the ledge and the pool. */
function spray(ink: Stroke, since: number) {
  const { cut, release, impact } = FALL_TIME;
  const [x, y] = FALLS.pool;
  const drop = (t: number, life: number, east: number, down: number, vx: number, vy: number, size: number, tail: number) => {
    if (t <= 0 || t >= life) return;
    const a = east + t * vx;
    const b = down + t * (vy + 335 * t);
    const light = smooth(t / .045) * smooth((life - t) / .24) * smooth((y + 6 - b) / 16);
    if (!light) return;
    const back = Math.min(t, tail);
    ink([(a - back * vx) * PIXEL, (back * (vy + 670 * t) - b) * PIXEL], [a * PIXEL, -b * PIXEL],
      size * .77, size, 0xe3f9ff, light * .8, 0, .78);
  };
  if (since < impact) {
    for (let i = 0; i < 56; i++) {
      const [a, b, c] = [chance(i, 1), chance(i, 2), chance(i, 3)];
      const side = a < .5 ? -1 : 1;
      drop(since - cut - .096 * c, .36 + b * .41, 40 * a - 20, 0, side * (41 + c * 164), -99 * b, .48 + 1.17 * b, .018 * c);
      const born = cut + b * (release - cut);
      const rim = side * (17 + 33 * smooth(b));
      drop(since - born, .41 + .43 * c, rim, 1 + b * 7, side * (31 * c - 13), -16 * c, .55 + 1.1 * a, .011 * a);
      drop(since - born, .21 + .36 * a, rim * .67, -16 * b, side * (37 + 90 * c), -93 * b - 59 * a, .55 + .87 * c, .009 + .006 * b);
    }
  }
  if (since < impact - .4) return;
  for (let i = 0; i < 150; i++) {
    const [a, b, c, d] = [chance(i, 4), chance(i, 5), chance(i, 6), chance(i, 7)];
    const low = i >= 36;
    const side = a < .5 ? -1 : 1;
    const t = since - impact + (low ? 0 : .36) - .42 * b * b;
    drop(t, .49 + c * .67, (low ? x : -9) + side * (7 + 28 * b), low ? y : FALLS.ledge,
      side * (34 + 126 * Math.abs(2 * a - 1) * (low ? 1.26 : .64)), -(low ? 109 + c * 232 : 28 + c * 124), .62 + d * 1.14, .005 + .022 * d ** 5);
  }
}

export function createFalls(palette: Palette): Drawing {
  const { quad, blank, surroundings, show } = palette;
  const attention = createEased();
  let brush: ReturnType<typeof createBrush> | undefined;
  return {
    draws: ['falls', 'spindrift'],
    needs: ({ awake }, stays) => stays || awake.falls !== undefined ? ROCK : undefined,
    paint(draw, { look, pointed, now, awake: { falls: since = -1 } }) {
      const across = look.view.scale * (FALLS.bounds[2] - FALLS.bounds[0]);
      const opacity = smooth((across - FALLS.meantFrom) / 5);
      const bounds = since >= 0 ? FALLS.body : GLINT;
      if (!opacity || !overlap(look.ground, bounds)) return;
      const rock = since >= 0 ? show(FALLS_ROCK, now) : undefined;
      const gaze = attention(Number(pointed === 'falls'), now, [330, EASE.soft]);
      const origin = look.on(ORIGIN);
      draw({
        pipeline: 'falls', mesh: quad, textures: { ...surroundings, picture: rock?.texture ?? blank },
        numbers: { area: areaOf(look, bounds), origin, opacity, gaze, since: rock ? since : -1 },
      });
      if (!rock || since < FALL_TIME.cut || since > FALL_TIME.clear) return;
      brush ??= createBrush(palette, 256);
      spray(brush.scaled(PIXEL, opacity), since);
      const drops = brush.take();
      if (drops.stream.length) draw({ pipeline: 'spindrift', ...drops, textures: surroundings, numbers: { origin } });
    },
  };
}
