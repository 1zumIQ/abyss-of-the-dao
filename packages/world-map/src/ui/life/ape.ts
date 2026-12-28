import { APE, apeGround } from '../art/ape';
import { chance, clamp, mix, sample, smooth } from '../math';

const { cub, star, hand, palms, heart } = APE;
const { rest, toes, leap, ask, receive, keep, back, blink, watch, rock } = cub;
const [CATCH, LOWER, OFFER, GIVE, HUG, AGAIN, END] = [4.05, 4.65, 6.02, 6.43, 7.15, 10.05, 12.38];

export const APE_COURSE = {
  lasts: () => END,
  shot: {
    enters: 1.25, leaves: 1.74,
    view(t: number, aspect: number) {
      const tall = smooth((1.48 - aspect) / .93);
      const close = smooth((t - LOWER) / 3.36);
      const x = mix(39 - 68 * tall, -16, close);
      // On a tall screen lift the hands clear of the shadow under the inscription.
      const y = mix(-263 + 88 * tall, -89 + 49 * tall, close);
      const w = mix(601 - 270 * tall, 446 - 228 * tall, close);
      const h = mix(456 + 77 * tall, 346, close);
      return { bounds: apeGround(x - w, y - h, x + w, y + h), behind: APE.place };
    },
  },
} as const;

/** Each crouch starts a little deeper. The toes leave the ridge only after both knees have straightened. */
const TRIES = [[2.32, .53, 42], [3.87, .61, 53], [5.83, .67, 60]];
function attempt(clock: number, amount: number) {
  const t = clock % 8.4;
  for (const [start, span, high] of TRIES) {
    const age = t - start;
    if (age < -.5 || age > span + .45) continue;
    const u = clamp(age / span);
    const rise = u * (1 - u) * 4 * amount;
    const crouch = 1 - high / 60;
    const [, pose] = sample([
      [-.5, start === TRIES[0][0] ? toes : rest], [-.19, 5 * crouch], [0, toes], [.2, leap],
      [span - .19, leap], [span, toes - 2], [span + .12, 1], [span + .45, rest],
    ], age);
    return [mix(rest, pose, amount), -7 * rise, high * rise];
  }
  const reach = smooth((t - .34) / 1.11) * smooth((2.32 - t) / .5);
  const blinkAt = Math.abs(t - 7.32);
  if (amount === 1 && blinkAt < .13) return [blink + 3 * smooth(1 - blinkAt / .13), 0, 0];
  return [mix(rest, toes, reach * amount), 0, 0];
}

/** The gap between the fingertips, first well beyond the ridge, then on the star and, at the end, just above the palms. */
const REACH = [
  [0, 521, 34, .45], [1.2, 350, -128, .43], [2.25, 72, -332, .26],
  [3.19, -66, -319, .155], [3.69, ...star, .118], [CATCH, ...star, .075],
  [LOWER, -108, -312, -.022], [5.46, -140, -182, -.19],
  [OFFER, palms[0] - 3, palms[1] - 29, -.346], [OFFER + .21, palms[0] - 3, palms[1] - 29, -.346],
  [6.97, -99, -224, -.18], [7.89, 77, -275, .23], [9.28, 445, -45, .51],
];

/** A pinch shakes a few grains loose. At the second touch they rise from the palms like the embers of the peak. */
export function stardust(t: number) {
  if (t < CATCH || t > GIVE + 1.88) return undefined;
  const placed = t >= GIVE;
  const [x, y] = placed ? palms : star;
  const rows: number[] = [];
  for (let i = 0; i < 9; i++) {
    const n = chance(i, 41);
    const age = (t - (placed ? GIVE : CATCH) - n * .29) / (.87 + .71 * chance(i, 38));
    if (age < 0 || age >= 1) continue;
    const outward = (chance(i, 2) - .55) * (56 + 152 * age);
    const travel = age * (52 + 127 * chance(i, 49)) + 15 * Math.sin(i + age * 4);
    const size = (.31 + .77 * chance(i, 6)) * smooth(age * 7) * smooth((1 - age) * 2.5);
    if (size > .12) rows.push((x + outward) / APE.scale, (-y + (placed ? 1 : -.76) * travel) / APE.scale, size, n);
  }
  return rows.length ? new Float32Array(rows) : undefined;
}

/** Once pinched there is just one position for both the star and the fingers. Once released it follows the two palms. */
export function apeAt(clock: number, since: number, gaze: number) {
  const t = Math.max(0, since);
  const waiting = 1 - smooth((t - .32) / .64) + smooth((t - END + .8) / .8);
  const [trying, dx, lift] = attempt(clock, waiting);
  const reach = smooth((t - 4.53) / 1.26);
  const hug = smooth((t - HUG) / 1.29);
  const look = smooth((t - .97) / 1.14) * smooth((4.51 - t) / 1.76);
  const relax = smooth((t - AGAIN) / 1.18);
  let pose = trying;
  if (look > 0) pose = mix(watch, rock - 1, look);
  if (reach > 0 && relax < 1) pose = mix(ask, receive, reach) + (keep - receive) * hug + (back - keep) * relax;

  const [, x, y, tilt] = sample(REACH, t);
  const pinch = smooth((t - 3.08) / (CATCH - 3.08)) * smooth((6.8 - t) / .74);
  const mist = smooth((t - .22) / 1.6) * smooth((9.25 - t) / 1.25);
  const release = smooth((t - OFFER) / (GIVE - OFFER));
  const light = smooth((t - OFFER + .46) / .94) * smooth((AGAIN + .62 - t) / 1.52);
  const held = t >= CATCH && t < AGAIN;
  const bob = waiting * Math.sin(clock * 2.32);
  const sx = held ? mix(x, mix(palms[0], heart[0], hug), release) : star[0] + 2 * bob;
  const sy = held ? mix(y, mix(palms[1], heart[1], hug), release) : star[1] + 3 * bob - lift * .074;
  // One light goes into the fur. Another gathers in the cloud as the camera leaves.
  const shine = (smooth((AGAIN - t) / .95) + smooth((t - AGAIN - .39) / 1.38))
    * (1 + gaze * .26 + .095 * Math.sin(clock * 4.4) + .47 * smooth(1 - Math.abs(t - CATCH) / .39) - .16 * light);
  return {
    cub: [pose, dx, lift], grip: [x, y, tilt, pinch * hand.shut], star: [sx, sy, shine, 1 - light * .51 - pinch * .21 - lift * .006],
    mist, light, since: t,
  };
}
