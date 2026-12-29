import { GOURD } from '../art/gourd';
import { chance, clamp, mix, smooth } from '../math';
import { beastAt, BEHIND, DUCKS, HANGS, NEAR, ROLLS, TIME, WATCHES } from './gourd-beast';
import { shaken } from './gourd-shake';
import { mouthAt, type Coils } from './gourd-things';

const { home, hides } = GOURD;

/** A blade or a plume of the silver grass in which the tamer crouches, or a blade of the turf before it: where it grows, how long and wide it is, how it leans and bends at rest, and how deep in the clump it stands. */
type Blade = Readonly<{ x: number; y: number; long: number; wide: number; lean: number; bend: number; seed: number; kind: 'blade' | 'plume' | 'turf'; deep: number }>;
const [BLADES, PLUMES] = [176, 17];
/** So many more stand close together before the way on which the beast ducks. */
const THICK = 34;
/** And so many short ones hang out of its foot all along the front. */
const SKIRT = 46;
/** Tufts on the trodden turf: where each grows, how many blades it has, how large it is and to which side it leans. */
const TUFTS = [[-4.12, -.42, 7, 1.2, -.25], [-3.62, -.62, 4, .7, .2], [-1.86, -.66, 5, .8, .15], [-2.7, -1.28, 9, 1.35, -.1], [.12, -1.02, 8, 1.2, -.2], [.5, -.9, 4, .7, .35], [2.42, -.86, 9, 1.3, .1], [3.02, -1.12, 5, .85, -.15]] as const;
const [WEST, EAST, HEART] = [3.35, 9.7, 6.3];
/** The clump is round, so its foremost blades stand on a curve. */
const frontAt = (x: number) => -.42 + .55 * ((x - HEART) / 3.3) ** 2;
/** From a few steps away nobody sees blades, but five tufts of them, each with its middle and half its width. The sun comes from the left. */
const MASSES = [[4.15, .8], [5.45, .6], [6.65, .8], [7.95, .65], [9.05, .6]] as const;
const shadeAt = (x: number, y: number) => {
  const [middle, half] = MASSES.reduce((best, one) => Math.abs(x - one[0]) / one[1] < Math.abs(x - best[0]) / best[1] ? one : best);
  return clamp(.14 + .42 * y + .34 * (x - middle) / half);
};
/** Before the hat the blades are shorter, or nobody would see that peek out. */
const besideHat = (x: number) => smooth(1 - Math.abs(x - hides[0]) / 1.2);
export const REEDS: readonly Blade[] = [
  ...Array.from({ length: BLADES + PLUMES }, (_, i): Blade => {
    const plume = i >= BLADES;
    const share = plume ? (i - BLADES + .6 * chance(i, 81)) / PLUMES : (i + chance(i, 81)) / BLADES;
    const x = plume ? mix(WEST + .9, EAST - 1.1, share) : mix(WEST, EAST, share);
    const core = clamp(1 - ((x - HEART) / 3.5) ** 2);
    // No plume hangs before the hat.
    const y = plume ? Math.max(-.1 + 1.05 * chance(i, 82), Math.abs(x - hides[0]) < 1.5 ? hides[1] + .12 : -1) : mix(frontAt(x), 1.04, chance(i, 82));
    const lean = (x - HEART) * .10 + (chance(i, 83) - .5) * (plume ? .3 : .6);
    return {
      x, y, long: plume ? mix(2.1, 3.1, core) * mix(.8, 1.1, chance(i, 84)) : mix(.85, 2.6, core) * mix(.7, 1.1, chance(i, 84)) * (y < hides[1] ? 1 - .36 * besideHat(x) : 1), wide: plume ? mix(.30, .42, chance(i, 85)) : mix(.05, .115, chance(i, 85)),
      lean, bend: Math.sign(lean) * (plume ? mix(.9, 1.5, chance(i, 86)) : mix(.9, 2.4, chance(i, 86))), seed: chance(i, 87), kind: plume ? 'plume' : 'blade', deep: plume ? .3 * clamp(.12 + y * .75) : shadeAt(x, y + .3 * (chance(i, 88) - .5)),
    };
  }),
  ...Array.from({ length: THICK }, (_, i): Blade => {
    const aside = (i + chance(i, 61)) / THICK - .5;
    const x = DUCKS[0] - .45 + 3.3 * aside;
    return { x, y: -.30 + .12 * (aside * 2) ** 2 + .3 * chance(i, 62), long: mix(1.05, 1.8, chance(i, 63)) * (1 - .3 * besideHat(x)) * (1 - .35 * Math.max(0, -aside * 2)), wide: mix(.06, .11, chance(i, 64)), lean: aside * .5 + .5 * (chance(i, 65) - .5), bend: (aside < 0 ? -1 : 1) * mix(.7, 1.6, chance(i, 66)), seed: chance(i, 67), kind: 'blade', deep: .7 * shadeAt(x, 0) };
  }),
  ...Array.from({ length: SKIRT }, (_, i): Blade => {
    const x = mix(WEST - .05, EAST + .05, (i + chance(i, 51)) / SKIRT);
    const lean = (x - HEART) * .14 + .9 * (chance(i, 52) - .5);
    return { x, y: frontAt(x) - .03 - .10 * chance(i, 53), long: mix(.42, .95, chance(i, 54)), wide: mix(.045, .085, chance(i, 55)), lean, bend: Math.sign(lean) * mix(1.1, 2.2, chance(i, 56)), seed: chance(i, 57), kind: 'blade', deep: .75 * shadeAt(x, .1) };
  }),
  ...TUFTS.flatMap(([x, y, count, size, leans], tuft) => Array.from({ length: count }, (_, i): Blade => {
    const aside = (i + .2 + .6 * chance(i, tuft, 90)) / count - .5;
    return {
      x: x + aside * .3 * size, y: y + .07 * (chance(i, tuft, 91) - .5), long: size * mix(.26, .5, chance(i, tuft, 92)) * (1 - .9 * aside ** 2), wide: .03 * mix(.8, 1.2, chance(i, tuft, 94)),
      lean: leans + aside * 1.15 + .3 * (chance(i, tuft, 95) - .5), bend: (leans + aside) * 1.5, seed: chance(i, tuft, 93), kind: 'turf', deep: 0,
    };
  })),
].sort((a, b) => b.y - a.y);
/** Behind whoever is in there, before them, or before a sleeve that reaches out to the left. */
export type Depth = 'behind' | 'before' | 'nearest';
export const depthOf = ({ x, y }: Blade): Depth => y >= hides[1] - .02 ? 'behind' : x < hides[0] + .3 ? 'before' : 'nearest';
/** The few that the light pulls out by the roots, by the beat in which each lets go. */
const LOOSE = new Map(REEDS.filter(({ kind, x, y }) => kind === 'blade' && x < 5.6 && y < .5).filter((_, i) => i % 7 === 2).map((blade, i) => [blade, 3 + .8 * i]));

/** Where something comes down on the grass, how hard, and in which beat. */
const STAMPS = (() => {
  const { stands, pops, lands, pins, kicks, again, stars, seated } = TIME;
  return [
    ...ROLLS.slice(0, 2).map(([, until, , x]) => [x, 0, .5, until] as const), [0, 0, .9, stands], [home[0], home[1], .9, lands], [-.35, 0, .5, pops + 9], [BEHIND[0], BEHIND[1], .6, pins - 1],
    [0, 0, .95, again], [WATCHES[0], WATCHES[1], .6, kicks + 7], [NEAR[0], NEAR[1], .6, stars + 10], [home[0], home[1], .9, seated],
  ] as const;
})();
/** Bits of grass that fly up where something comes down: of each stamp so many, and how long they are in the air, in beats. */
const [SNIPS, FLIES] = [7, 15];

/** How a blade stands at a moment: where it is rooted, how it leans and bends, how much light falls on it, how much of it is light, and how dark it stands before one. */
export type Stand = Readonly<{ x: number; y: number; lean: number; bend: number; long: number; light: number; hot: number; against: number }>;
export function standsAt(blade: Blade, beat: number, clock: number, coils?: Coils): Stand | undefined {
  const { x, y, seed } = blade;
  let { lean, bend } = blade;
  const breeze = .5 + .5 * Math.sin(clock * .37 + x * .12);
  lean += (.03 + .05 * breeze) * Math.sin(clock * (1.1 + .5 * seed) - x * .7 + seed * 2);
  bend += (.10 + .16 * breeze) * Math.sin(clock * (1.3 + .6 * seed) - x * .7 + seed * 2 - .7);
  if (blade.kind === 'turf') {
    // Whatever comes down beside it makes it shiver.
    for (const [at, north, hard, stamped] of STAMPS) {
      const since = beat - stamped;
      if (since > 0 && since < 30) lean += (x < at ? -1 : 1) * .8 * hard * smooth(since / 2) * Math.exp(-1.1 * Math.hypot(x - at, 1.6 * (y - north)) - .15 * since) * Math.cos(.95 * since - .6);
    }
    // The light on the ground warms it, too.
    const light = coils ? .8 * coils.shines * Math.exp(-.9 * Math.abs(x - coils.from[0]) - 1.2 * Math.abs(y - coils.from[1])) : 0;
    return { x, y, lean, bend, long: blade.long, light, hot: 0, against: 0 };
  }
  if (beat < 0) return { x, y, lean, bend, long: blade.long, light: 0, hot: 0, against: 0 };
  const { opens, shuts, pops, fires, sticks, strolls, gone, stirs, flash, out, throws } = TIME;
  // Something rustles in there: the throw, the start when it goes wrong, the way in of the beast and its way out.
  for (const [at, where, hard] of [[1, 4.6, .5], [pops, 4.9, .3], [out, 4.6, .4], [throws, 4.6, .4]]) {
    const since = beat - at;
    if (since > 0 && since < 40) lean += hard * smooth(since / 5) * Math.exp(-(((x - where) / 1.1) ** 2) - since * .12) * Math.sin(since * .5 + seed) * (x < where ? -1 : 1);
  }
  let light = .5 * smooth((beat - opens) / 5) * smooth((shuts - beat) / 5) * clamp((5.6 - x) / 3);
  // It steps aside for whoever wades through it.
  if (beat > strolls && beat < flash + 4) {
    const aside = x - beastAt(Math.min(beat, flash))!.x;
    const side = aside < 0 ? -1 : 1;
    const closes = smooth((flash + 4 - beat) / 4);
    const near = smooth(1.15 - Math.abs(aside)) * closes;
    // Before that as it crouches there it is pressed down to both sides, or nobody would see how it looks out.
    const pressed = smooth(2.1 - Math.abs(aside)) * closes * smooth((beat - gone + 12) / 12) * Number(depthOf(blade) !== 'behind');
    lean = mix(lean + near * .34 * side, side * (.38 + .75 * (seed * 7.3 % 1)), pressed);
    bend = mix(bend + near * .3 * side, side * (.7 + 1.3 * seed), pressed);
  }
  // It shakes as the gourd does that is in there now, first to the left and then to the right, and the tips follow late.
  const shakes = (late: number) => shaken(beat - stirs[0] - late, -1) + shaken(beat - stirs[1] - late, 1);
  const near_ = Math.exp(-(((x - DUCKS[0]) / 2.2) ** 2));
  lean += 1.15 * near_ * shakes(0);
  bend += 1.8 * near_ * (shakes(1.8) - .4 * shakes(0));
  if (beat > out - 2 && beat < throws + 12) {
    // And for whoever is held out over it.
    const aside = x - HANGS[0] - .15;
    const parted = (aside < 0 ? -1 : 1) * smooth(1.7 - Math.abs(aside)) * smooth((beat - out + 2) / 4) * smooth((throws + 12 - beat) / 8);
    lean += .24 * parted;
    bend += .9 * parted;
  }
  if (beat > fires && beat < sticks + 14) {
    const pull = smooth((beat - fires - 1) / 7) * smooth((sticks + 3 - beat) / 7);
    const flutter = .05 * Math.sin(beat * (.5 + .25 * seed) + x * 2);
    const swings = beat > sticks - 3 ? .3 * Math.exp(-.2 * (beat - sticks + 3)) * Math.sin((beat - sticks + 3) * .7) : 0;
    lean += pull * (-.62 * clamp(1.2 - (x - 3.2) / 7) + flutter) + swings;
    bend = mix(bend, -1.25 - .5 * seed, pull * .85);
    light = Math.max(light, .8 * pull * clamp(1.1 - (x - 3.2) / 3.4));
    const lets = LOOSE.get(blade);
    if (lets !== undefined && beat > fires + lets) {
      const t = clamp((beat - fires - lets) / 8);
      if (t === 1) return undefined;
      const [u, v] = mouthAt(beat)!.on;
      const go = t * t * (1.7 - .7 * t);
      const round = seed * 6 + 7 * go;
      return { x: mix(x, u, go), y: mix(y + .4 * t, v, go) + .75 * Math.sin(round) * (1 - go) * smooth(t * 3), lean: lean - (2.2 + 2 * seed) * go, bend, long: blade.long * (1 - .8 * go), light: .8, hot: .3 * smooth(go * 1.5 - .25), against: 0 };
    }
  }
  if (LOOSE.has(blade) && beat > sticks && beat < flash) return undefined;
  if (beat > flash - 1 && beat < flash + 40) {
    // One flash from within, and all of it is blown outwards. What stands behind that is lit, and what stands before it is dark.
    const since = beat - flash;
    const away = x - DUCKS[0] + .3;
    lean += .42 * Math.sign(away) * Math.exp(-Math.abs(away) * .35) * smooth((since + 1) / 4) * Math.exp(-.07 * Math.max(0, since - 3));
    const near = Math.exp(-((away / 2.2) ** 2));
    const burns = smooth((since + 1) / 3) * smooth((10 - since) / 8);
    const behind = depthOf(blade) === 'behind';
    return { x, y, lean, bend, long: blade.long, light: behind ? Math.max(light, burns * Math.sqrt(near)) : light, hot: behind ? .55 * burns * near ** 2 : 0, against: behind ? 0 : burns * near };
  }
  return { x, y, lean, bend, long: blade.long, light, hot: 0, against: 0 };
}

/** What flies up at the stamps, as blades that nothing holds. */
export const snipsAt = (beat: number) => STAMPS.flatMap(([x, y, hard, stamped], stamp) => {
  const t = (beat - stamped) / FLIES;
  if (t <= 0 || t >= 1) return [];
  return Array.from({ length: Math.round(SNIPS * hard) }, (_, i) => {
    const [side, up, spin, seed] = [96, 97, 98, 99].map((salt) => chance(i, stamp, salt));
    const away = (side - .5) * 2;
    const rises = hard * mix(.7, 1.5, up);
    return {
      x: x + Math.sign(away) * .4 + away * (.12 + .75 * hard * t), y: y - .12 + .22 * (spin - .5) + rises * 4 * t * (1 - t) * .5, lean: away * 1.2 + (spin - .5) * 14 * t, bend: (seed - .5) * 2.4,
      long: mix(.09, .17, seed) * smooth((1 - t) * 5), wide: .022, seed,
    };
  });
});
