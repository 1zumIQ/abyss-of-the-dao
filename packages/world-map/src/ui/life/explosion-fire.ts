import { RISE, TILT } from '../art/kun';
import { along, chance, mix, smooth, TURN, type Keys } from '../math';
import { bowlAt, heightAt } from './explosion-land';

/**
 * The fire over the far bank, form by form. It is no simulation: a ring of fire climbs and widens on a column, and every billow in it rides up the inside, over the top and down the outside, which rolls the whole crown while it
 * rises. Out of the open cup lick tongues of flame, and at both ends they sweep out into horns. All of it is told in 亿里 from the spot of the blast, and in seconds since that.
 */

/** For so many seconds something of it is left. */
export const SMOKES = 18;

/** The fire has to be a match for the tower of seals. It only grows by so much once it has begun to climb: in its first moments white and red follow each other so fast that a larger one would flash (`tooling/kit/flashes.py`). */
const LARGE = 1.12;
const enlarged = (keys: Keys): Keys => keys.map(([time, value]) => [time, value * mix(1, LARGE, smooth((time - .9) / 1.6))] as const);
/** How high the ring hangs, how wide it is from its middle, how thick, and how far it has rolled, in radians. */
const HIGH: Keys = enlarged([[0, 3], [.12, 9], [.3, 20], [.6, 34], [.95, 52], [1.8, 85], [3, 106], [5, 128], [6.5, 160], [8, 196], [10, 240], [13, 290]]);
const WIDE: Keys = enlarged([[0, 4], [.12, 18], [.3, 33], [.6, 44], [.95, 55], [1.8, 74], [3, 90], [5, 104], [8, 124], [13, 160]]);
const THICK: Keys = enlarged([[0, 8], [.12, 27], [.3, 37], [.6, 40], [.95, 38], [1.8, 35], [3, 33], [5, 34], [8, 38], [13, 46]]);
const ROLLED: Keys = [[0, 0], [.8, 1.6], [2, 3.6], [3.5, 5.4], [6, 7.4], [10, 9.4], [14, 10.4]];
/** How hot the fire as a whole is: above 1 all of it is white gold, and at 0 it is smoke. */
const HEAT: Keys = [[0, 1.75], [.28, 1.7], [.5, 1.42], [.9, 1.16], [1.5, .98], [2.4, .82], [3.4, .62], [4.4, .34], [5.6, .08], [7.5, -.2], [9.4, -.75]];
/** The same of what burns in the cup and in the column, which goes on when the crown around it has long become smoke. */
const BURNS: Keys = [[0, 1.75], [.28, 1.7], [.5, 1.42], [.9, 1.16], [1.5, .98], [2.4, .84], [3.6, .76], [4.8, .60], [6, .38], [7.4, .1]];

/** How brightly it still burns within, which shows through the creases of the smoke. */
const CORE: Keys = [[0, .3], [1.5, .34], [3, .60], [4.6, .85], [6.4, .70], [8.6, .22], [10.5, 0]];

/** How fast a stone falls on the picture, in 亿里 and seconds. From so far away that looks slow. */
export const FALLS = 84;

type Spot = readonly [east: number, north: number, up: number];
/** Where a spot is on the picture, and how near to us. */
const seen = ([east, north, up]: Spot) => ({ x: east, y: north * TILT + up * RISE, near: up * TILT - north * RISE });
/** How wide the ball of light is by which it begins, and how wide all of it is by then, with the ring that climbs out of it. */
const ballAt = (t: number) => 12 + 56 * (1 - Math.exp(-t / .13)) + 34 * t;
const roundAt = (t: number) => Math.max(ballAt(Math.min(t, .5)), along(WIDE, t) + 1.12 * along(THICK, t));
const luckOf = (key: number, index: number) => (which: number) => chance(key, index, which);

/** One large round form: which way it rolls along the ring and how far it has, how much of it is eaten away, how hot it is, how much light falls on it from the heart of the fire and how much of it shows. */
type Billow = Readonly<{ at: Spot; size: number; around: number; roll: number; luck: number; gone: number; hot: number; /** The ball of light at first is white but for its rim. */ first?: boolean; lit: number; shown?: number }>;
/** The numbers of a billow, in the order of `puff` in `pipelines.ts`. */
const PUFF = 12;
/** As many billows as one half of the crown can have. */
export const MOST_BILLOWS = 96;

/** Heads of smoke that climb out of the cup one after another: when, from where, as shares of how wide the ring is, how large they are and how far up they go. */
const HEADS = [[2.8, .24, .48, 34, 38], [3.4, -.40, .44, 25, 22], [4.7, -.06, .36, 21, 52]] as const;

/** Billows along each of its two curls. */
const CURL = 7;

/** The crown: a ring of billows that roll about it, and later the smoke out of its cup. What lies before the fire in there comes in the second half. */
function crown(t: number): readonly [behind: Billow[], before: Billow[]] {
  const [high, wide, thick, rolled, heat] = [HIGH, WIDE, THICK, ROLLED, HEAT].map((keys) => along(keys, t));
  const halves: readonly [Billow[], Billow[]] = [[], []];
  // As it cools, its far side swells and climbs over the near one, which sinks: a cap over a heart that still glows. In the end the wind takes all of it along, and it thins to mist.
  const cools = smooth((t - 2.7) / 3);
  const [old, thin] = [smooth((t - 6) / 6), 1 - .88 * smooth((t - 7.2) / 5)];
  const blown = 3.4 * Math.max(0, t - 4.4) ** 1.6;
  /** One after another they are eaten away, from their creases on, and the mountains show through. */
  const lost = (luck: number, from = 5.2) => smooth((t - from - 4 * luck) / 3.8);
  /** At first it is a dome. Then no side of it is like the other. */
  const bent = smooth((t - .7) / 1.4);
  const [AROUND, OVER] = [12, 3];
  for (let i = 0; i < AROUND * OVER; i++) {
    const luck = luckOf(1, i);
    const row = Math.floor(i / AROUND);
    const turn = ((i % AROUND) + row / OVER + .5 * (luck(1) - .5)) / AROUND * TURN;
    // 0 is its outer side, a quarter turn the top, and half a turn the inside.
    const over = (row + .6 * (luck(2) - .5)) / OVER * TURN - rolled * mix(.9, 1.1, luck(3));
    const [side, back] = [Math.cos(turn), Math.sin(turn)];
    const far = wide * (1 + .20 * cools * side * side) + thick * .42 * Math.cos(over);
    // Both ends of the crown reach higher than its middle.
    const lifts = bent * (wide * (.20 * side ** 4 * (1 - .5 * cools) + .10 * side) + 7 * Math.sin(3 * turn + 1)) + cools * back * (back > 0 ? 20 : 9);
    const fresh = .5 + .5 * Math.cos(over - 2.1);
    halves[back > 0 ? 0 : 1].push({
      at: [far * side + blown, far * back, high + thick * .42 * Math.sin(over) + lifts + .5 * blown], size: thick * mix(.62, 1.30, luck(5) ** 1.4) * (1 + .10 * side * bent) * (1 + cools * (.26 * back - .16 * side * side)) * mix(1, .85, old),
      around: turn, roll: over, luck: luck(6), gone: lost(luck(7)), hot: heat - .10 + .30 * (fresh - .55) + .16 * (luck(8) - .5), lit: 1, shown: thin,
    });
  }
  // Behind the fire in the cup it is dark and red, and nothing of the land is seen through there.
  for (let i = 0; i < 7 && t > 1; i++) {
    const luck = luckOf(44, i);
    const off = (i - 3) / 3;
    halves[0].push({
      at: [off * wide * .66 + blown, wide * .34, high * (.92 - .16 * off * off)], size: wide * mix(.42, .54, luck(1)) * smooth((t - 1) / .5), around: Math.PI / 2, roll: -.5 * t, luck: luck(2), gone: lost(luck(3), 4.8), hot: Math.min(heat - .2, .34) + .10 * (luck(4) - .5), lit: .5, shown: thin,
    });
  }
  // Half a beat later smoke climbs out of the cup, head by head. Each is a small crown itself, which rolls as it climbs, on a stem.
  for (const [index, [from, east, north, large, climbs]] of HEADS.entries()) {
    const age = t - from;
    if (age <= 0) continue;
    const up = high * .62 + climbs * (1 - Math.exp(-age / 1.6)) + 4 * age;
    const size = large * mix(.45, 1, smooth(age / 1.8)) * (1 + .05 * age);
    for (let part = 0; part < 9; part++) {
      const luck = luckOf(30 + index, part);
      const turn = (part + .5 * luck(1)) / 6 * TURN;
      const [rim, stem] = [part < 6, part > 6];
      const far = rim ? size * .74 : 0;
      halves[0].push({
        at: [east * wide + far * Math.cos(turn) + blown, north * wide + far * Math.sin(turn), up + size * (rim ? .10 * luck(3) : stem ? -.85 * (part - 6) : .40) + .5 * blown], size: size * (rim ? mix(.56, .84, luck(2)) : stem ? .64 : .96),
        around: turn, roll: -1.5 * age, luck: luck(4), gone: lost(luck(6), 6.2), hot: .30 * heat + .80 * Math.exp(-age / .8) - .06, lit: mix(.45, 1, Math.exp(-age / 1.6)), shown: thin,
      });
    }
  }
  // Both ends of the crown curl outwards and down as the horns of flame there turn into smoke.
  const curls = smooth((t - 3) / 2);
  for (let i = 0; i < CURL * 2 && curls > 0; i++) {
    const luck = luckOf(41, i);
    const [side, share] = [i % 2 ? 1 : -1, Math.floor(i / 2) / (CURL - 1)];
    const turn = -.5 + 4.6 * share * mix(.7, 1.05, curls);
    const wind = 27 * (1 - .66 * share) * curls;
    halves[0].push({
      at: [side * (wide * 1.12 + 12 + 26 * curls - wind * Math.cos(turn)) + blown, 8, high + .12 * wide + 12 + wind * Math.sin(turn)], size: mix(21, 8.5, share) * mix(.85, 1.15, luck(1)) * curls,
      around: side > 0 ? 0 : Math.PI, roll: -1.2 * t - share * 2, luck: luck(2), gone: lost(luck(3), 5), hot: heat + .16 - .30 * share, lit: .8, shown: thin,
    });
  }
  // The stem that ties it to the ground: smoke that winds up around the fire in it.
  const STEM = 20;
  const grows = smooth((t - 2.2) / 1.6);
  for (let i = 0; i < STEM && grows > 0; i++) {
    const luck = luckOf(42, i);
    const climbs = i / STEM + .085 * t;
    const share = climbs - Math.floor(climbs);
    const turn = i * 2.4 + 1.3 * share + .35 * t;
    const far = wide * (.19 + .26 * (1 - share) ** 3 + .17 * share ** 3);
    halves[Math.sin(turn) > 0 ? 0 : 1].push({
      at: [far * Math.cos(turn) + blown * share, far * Math.sin(turn), share * high * .82], size: (15 + 9 * luck(1)) * grows * smooth(share / .1) * smooth((1 - share) / .1), around: turn, roll: -climbs * TURN, luck: luck(2),
      // It is torn off from the ground first, so that one sees what is left there.
      gone: smooth((t - 4.1 - 1.7 * share - .7 * luck(3)) / 1.5), hot: heat + .10 - .24 * share, lit: 1, shown: thin,
    });
  }
  // Small ones break away from its outline, and the wind takes them.
  for (let i = 0; i < 9; i++) {
    const luck = luckOf(43, i);
    const age = t - 3.6 - 3 * luck(1);
    if (age <= 0) continue;
    const turn = mix(.15, .95, (i + luck(2)) / 9) * Math.PI;
    const far = wide * 1.05 + thick * .5 + 11 * age;
    halves[0].push({
      at: [far * Math.cos(turn) + blown + 3 * age, 6, high + .72 * far * Math.sin(turn) + 3 * age], size: mix(4, 9, luck(3)) * smooth(age / .6) * (1 + .06 * age), around: luck(4) * TURN, roll: -1.6 * age, luck: luck(5), gone: smooth((age - .8) / 3.6), hot: .1, lit: .5, shown: thin,
    });
  }
  return [halves[0].slice(0, MOST_BILLOWS), halves[1].slice(0, MOST_BILLOWS)];
}

/** What burns: in the cup, on the ground at its foot, and in the column that feeds it. */
function* burning(t: number): Generator<Billow> {
  const [high, wide, thick, rolled, heat] = [HIGH, WIDE, THICK, ROLLED, BURNS].map((keys) => along(keys, t));
  const sinks = smooth((t - 3.4) / 2.6);
  for (let i = 0; i < 9; i++) {
    const luck = luckOf(6, i);
    const turn = i / 9 * TURN + .4 * t;
    const far = i === 0 ? 0 : wide * .48 * (1 - .8 * sinks);
    yield { at: [far * Math.cos(turn), far * Math.sin(turn), high - thick * .35 - .12 * high * sinks], size: wide * mix(.38, .5, luck(1)) * (1 - .72 * sinks), around: turn, roll: -t * 2, luck: luck(2), gone: smooth((t - 3.3 - .9 * luck(3)) / 1.4), hot: heat + .34, lit: 1 };
  }
  const lies = smooth((t - 2.4) / 3);
  /** What feeds it from the ground is spent first. */
  const spent = smooth((t - 3.5) / 1.6);
  for (let i = 0; i < 9 && t < 8; i++) {
    const luck = luckOf(8, i);
    const turn = i / 8 * TURN + .3 * t;
    const far = i === 8 ? 0 : wide * .20 * (1 - .85 * lies);
    yield {
      at: [far * Math.cos(turn), far * Math.sin(turn) - 3, wide * .05 + bowlAt(far, t)], size: wide * mix(.11, .19, luck(1)) * smooth((t + .1) / .5) * (1 - .66 * lies), around: turn, roll: -2.2 * t, luck: luck(2), gone: smooth((t - 4.3) / 1.3),
      hot: heat + .12 - .20 * spent, lit: 1,
    };
  }
  // The column is widest where it leaves the ground and where it opens into the cup.
  const COLUMN = 30;
  for (let i = 0; i < COLUMN; i++) {
    const luck = luckOf(2, i);
    const climbs = i / COLUMN + .62 * rolled / TURN;
    const share = climbs - Math.floor(climbs);
    const waist = (.12 * wide + .26 * wide * (1 - share) ** 3 + .44 * wide * share ** 4) * smooth((t + .1) / .5) * (1 - .62 * smooth((t - 3) / 3.4));
    const turn = luck(1) * TURN + t * .5;
    yield {
      at: [waist * Math.cos(turn), waist * Math.sin(turn), mix(bowlAt(waist, t), high * .92, share)], size: mix(.15, .24, luck(2)) * wide * (1 - .6 * smooth((t - 3.6) / 3.4)) + 3, around: turn, roll: -climbs * TURN * 1.4, luck: luck(3),
      gone: smooth((t - 4.7 - 1.4 * share) / 1.4), hot: heat + .30 - .34 * spent * (1 - share) - .22 * share + .24 * (luck(5) - .5), lit: 1,
    };
  }
  // At the very first it is one ball of light on the ground. The ring has the same outline by the time in which that has spread, and is as white: so it only has to climb out of the ball, which goes down behind it.
  if (t >= .75) return;
  const ball = ballAt(t) * (1 - .55 * smooth((t - .3) / .42));
  for (let i = 0; i < 26; i++) {
    const luck = luckOf(7, i);
    // Its foot is a ring on the ground, and its crest is billows as well.
    const [foot, crest] = [i > 0 && i < 15, i >= 15];
    const turn = foot ? i / 14 * TURN : Math.PI * (i - 14.5 + .6 * (luck(4) - .5)) / 11;
    yield {
      first: true, at: foot ? [ball * .92 * Math.cos(turn), ball * .92 * Math.sin(turn), 3] : crest ? [ball * .84 * Math.cos(turn), 0, ball * (.16 + .92 * Math.sin(turn))] : [0, 0, ball * .16],
      size: ball * (i === 0 ? 1 : mix(.22, .42, luck(1))), around: foot ? turn : Math.PI / 2, roll: -t * 2.4, luck: luck(2), gone: smooth((t - .5) / .25), hot: 1.5 - .7 * t, lit: 0,
    };
  }
}

/** Stones that it throws out, in the order of `stone` in `pipelines.ts`, each on its own arc over the picture. The flatter one flies, the sooner it is down. */
export function stonesAt(t: number): Float32Array {
  const STONES = 20;
  return Float32Array.from(Array.from({ length: STONES }, (_, i) => {
    const luck = luckOf(21, i);
    const [side, age, steep] = [i % 2 ? 1 : -1, t - .08 - .34 * luck(3), mix(.42, 1.24, (i + luck(2)) / STONES)];
    const fast = mix(128, 176, luck(1));
    const [out, up] = [fast * Math.cos(steep) * side, fast * Math.sin(steep)];
    const lands = 2 * up / FALLS;
    const gone = smooth((age - lands + .1) / .7);
    return age < .05 || gone >= 1 ? [] : [10 * side, 9, out, up, mix(1.1, 4.0, luck(4) ** 3), Math.min(age, lands + .08), luck(5), gone];
  }).flat());
}

/** A tongue of flame: where it is rooted, how long it is, which way it sets out from upright and how far it bends on its way, how wide it is at its root, how much of it has torn off there, how hot it is, and a chance number. */
type Tongue = Readonly<{ at: Spot; long: number; leans: number; rises: number; curls: number; wide: number; torn: number; hot: number; luck: number; sways: number }>;
/**
 * The flames that sweep out of both ends of the crown: how far out they are rooted, as a share of how wide the ring is, how long they get, how far they lean out, by how much of that they straighten up again, how far their tip then curls
 * over, how wide they are, how much hotter than the rest, and for how many seconds each burns. Then it tears off and flies on, and another one takes its place.
 */
const HORNS = [
  [1.00, 78, 1.26, 1.10, 3.6, 12, -.04, 2.3], [.92, 60, .86, 1.15, 2.9, 12, .06, 1.7], [.80, 88, .52, 1.05, 3.4, 14, .12, 2.6], [1.06, 50, 1.66, .95, 3.5, 9, -.12, 1.5], [.66, 58, .22, .9, -2.6, 12, .12, 2.0], [1.04, 36, 2.05, .4, 2.8, 7, -.16, 1.2],
] as const;

function* tongues(t: number): Generator<Tongue> {
  if (t > 7.6) return;
  const [high, wide, thick, heat] = [HIGH, WIDE, THICK, BURNS].map((keys) => along(keys, t));
  const opens = smooth((t - 1.05) / .9);
  const dies = 1 - smooth((t - 4.2) / 2.4);
  /** In the end each dies down, one after another: what is left of it, from 1 to 0. It goes out from its root, so that no drop of fire is left hanging. */
  const stays = (from: number, luck: number) => 1 - smooth((t - from - 1.5 * luck) / 1.1);
  const tears = (share: number, left: number) => Math.max(share, .95 * smooth((1 - left) * 1.15));
  const lick = (key: number, i: number, every: number) => {
    const luck = luckOf(key, i);
    const turns = t / (every * mix(.8, 1.25, luck(1))) + luck(2);
    const [round, share] = [Math.floor(turns), turns % 1];
    return { share, luck: (which: number) => chance(key, i, round, which) };
  };
  // Along the far rim and the ends of the cup, each for about a second, then it tears off and is gone.
  const RIM = 46;
  for (let i = 0; i < RIM && opens > .2; i++) {
    const { share, luck } = lick(11, i, .95);
    const turn = (i + luck(3)) / RIM * TURN;
    const [side, back] = [Math.cos(turn), Math.sin(turn)];
    // The near rim stands before the cup, so only low flames show over it.
    if (back < -.35) continue;
    const tall = back > 0 ? 1 : 1 + 1.6 * back;
    const rises = smooth(share * 2.4);
    const left = stays(3.7, chance(11, i, 77));
    yield {
      at: [(wide - thick * .1) * side, (wide - thick * .1) * back, high + thick * .25 + .2 * wide * side ** 4], long: mix(22, 54, luck(4)) * tall * rises * opens * Math.min(1, .35 + dies) * left, leans: .95 * side + .5 * (luck(5) - .5), rises: .5,
      curls: (luck(7) > .3 ? side || 1 : -side) * mix(1, 3.8, luck(6)), wide: mix(7, 14, luck(8)) * (.3 + .7 * left), torn: tears(smooth((share - .5) / .5), left), hot: heat - .06 + .1 * (luck(10) - .5) - .3 * (1 - left) + 1.05 * (1 - opens), luck: luck(9), sways: 1,
    };
  }
  // The great flame in the middle.
  for (let i = 0; i < 20 && opens > .2; i++) {
    const { share, luck } = lick(17, i, 1.45);
    const off = (i / 19 - .5) * 2;
    const left = stays(4.2, chance(17, i, 77));
    yield {
      at: [off * wide * .5, wide * (.05 + .4 * luck(3)), high - thick * .3], long: mix(50, 118, luck(4) ** 1.3) * (1 - .55 * off * off) * smooth(share * 2) * opens * (.5 + .5 * dies) * left, leans: .55 * off + .5 * (luck(5) - .5), rises: .7,
      curls: mix(1.2, 4.4, luck(6)) * (luck(7) > .5 ? 1 : -1), wide: mix(12, 25, luck(8)) * (.35 + .65 * left) * (.6 + .4 * dies), torn: tears(smooth((share - .62) / .38), left), hot: heat + .10 - .25 * (1 - left), luck: luck(9), sways: 1,
    };
  }
  // The column burns upwards.
  for (let i = 0; i < 34; i++) {
    const { share, luck } = lick(15, i, .9);
    const turn = luck(3) * TURN;
    const waist = wide * mix(.10, .34, luck(4)) * (1 - .55 * smooth((t - 2.6) / 3));
    const left = stays(4.6, chance(15, i, 77));
    yield {
      at: [waist * Math.cos(turn), waist * Math.sin(turn) * .8 - 2, mix(bowlAt(waist, t) - 1, high * .34, luck(5) ** 2)], long: mix(26, 58, luck(6)) * smooth(share * 2.2) * smooth((t - .2) / .5) * (.45 + .55 * dies) * left, leans: .7 * Math.cos(turn) * (1 - luck(5)), rises: 1.3,
      curls: 1.6 * Math.cos(turn) + (luck(7) - .5), wide: mix(6, 12, luck(8)) * (.4 + .6 * left), torn: tears(smooth((share - .5) / .5), left), hot: heat + .16 - .25 * (1 - left), luck: luck(9), sways: .8,
    };
  }
  // The ground around its foot burns on, in low flames.
  for (let i = 0; i < 64 && t > .5; i++) {
    const { share, luck } = lick(18, i, .8);
    const turn = (i + luck(3)) / 64 * TURN;
    const far = wide * mix(.20, .80, luck(4)) * (1 - .34 * smooth((t - 2) / 3));
    const left = stays(3.2, chance(18, i, 77));
    yield {
      at: [far * Math.cos(turn), far * Math.sin(turn), bowlAt(far, t)], long: mix(16, 46, luck(5) ** 1.6) * smooth(share * 3) * smooth((t - .5) / .5) * left, leans: .45 * Math.cos(turn) + .5 * (luck(6) - .5), rises: .8, curls: 2.4 * (luck(7) - .5) + 1.4 * Math.cos(turn),
      wide: mix(5, 10, luck(8)), torn: tears(smooth((share - .5) / .5), left), hot: heat + .06 - .25 * (1 - left), luck: luck(9), sways: 1,
    };
  }
  for (const side of [-1, 1]) {
    for (const [i, [out, long, leans, rises, curls, broad, hot, every]] of HORNS.entries()) {
      const grows = smooth((t - .9 - .12 * i - (side > 0 ? 0 : .28)) / 1.4);
      if (grows <= 0) continue;
      const { share, luck } = lick(side > 0 ? 13 : 14, i, every);
      const left = stays(3.5, chance(13, i, side > 0 ? 77 : 78));
      const torn = tears(smooth((share - .52) / .44), left);
      const flies = 34 * torn;
      yield {
        at: [side * (wide * out + flies * Math.sin(leans)), wide * (.05 * i - .2), high + thick * .1 + wide * out * (side > 0 ? .25 : .10) + flies * Math.max(.25, Math.cos(leans))], long: long * mix(.66, 1.22, luck(3)) * (side > 0 ? 1.08 : .92) * smooth(share / .30) * grows * left,
        leans: side * (leans + .50 * (luck(4) - .5)), rises, curls: side * curls * mix(.6, 1.2, luck(5)) * smooth(share / .4), wide: broad * mix(.8, 1.2, luck(6)) * (1 - .4 * torn), torn, hot: heat + hot - .18 * torn - .25 * (1 - left), luck: luck(2), sways: .7,
      };
    }
  }
}

/** The fire that runs out over the ground from under the ball: how far that has got, and for how long it burns. The wave overtakes it. */
export const spillAt = (t: number) => (t <= .02 || t > 1.35 ? undefined : { reach: roundAt(t) * (1.02 + .34 * smooth((t - .04) / .5)), age: t });

/** The line of fire across the foothills. It wanders a little and lies on the ground as that is. */
const lined = (x: number): Spot => {
  const north = (9 * Math.sin(x / 43 + 1.1) + 5 * Math.sin(x / 17.3)) * smooth((Math.abs(x) - 30) / 60);
  return [x, north, heightAt(x, north)];
};
/** How far it goes to both sides, and spots along it on the picture, for its dust. */
const LINE = 330;
export const lineOf = (spots: number): readonly Readonly<{ x: number; y: number }>[] => Array.from({ length: spots + 1 }, (_, index) => seen(lined(LINE * (2 * index / spots - 1))));
/** Where each of its flames stands. */
let stands: readonly Spot[] | undefined;
const FLAMES = 170;
/** What burns along it: one flame after another goes up, from the middle outwards, most of them low and a few as high as a hill. Each is torn off and gone after less than a second. */
export function lineFireAt(t: number): Float32Array | undefined {
  if (t <= 0 || t > 2) return undefined;
  stands ??= Array.from({ length: FLAMES }, (_, i) => lined((i % 2 ? 1 : -1) * (44 + (LINE - 52) * (i + chance(51, i, 1)) / FLAMES)));
  const flames: Tongue[] = [];
  for (const [i, at] of stands.entries()) {
    const luck = luckOf(51, i);
    const [far, side] = [Math.abs(at[0]) / LINE, Math.sign(at[0])];
    const tall = mix(12, 62, luck(3) ** 1.8) * (1 - .62 * far) * (1 + .4 * Math.exp(-6 * far));
    const age = t - .02 - .46 * far - .14 * luck(2);
    const share = age / (mix(.40, .72, luck(4)) + .009 * tall);
    if (share <= 0 || share >= 1) continue;
    const [comes, torn, hot] = [smooth(share * 4.2), smooth((share - .46) / .5), 1.26 - .92 * share];
    const flame = (off: number, size: number, which: number) => flames.push({
      at: [at[0] + off, at[1], at[2] + 5 * torn], long: tall * size * comes * (1 - .25 * share), leans: .30 * side + .95 * (luck(which) - .5), rises: .6, curls: 4.6 * (luck(which + 1) - .35) * side, wide: mix(5, 11, luck(which + 2)) * size ** .5 * (1 - .55 * torn), torn, hot, luck: luck(which + 3), sways: 1,
    });
    flame(0, 1, 10);
    if (luck(5) > .5) flame(mix(-6, 6, luck(6)), mix(.35, .7, luck(7)), 20);
  }
  return tongueRows(flames.filter(({ torn, long }) => torn < .8 && long > 2));
}

/** The rows of some forms, the farthest first. */
function rowsOf<Each extends Readonly<{ at: Spot }>>(all: readonly Each[], row: (one: Each, at: ReturnType<typeof seen>) => readonly number[]) {
  const forms = all.map((one) => ({ one, place: seen(one.at) })).sort((a, b) => a.place.near - b.place.near);
  return Float32Array.from(forms.flatMap(({ one, place }) => row(one, place)));
}
const billowRows = (all: readonly Billow[]) => rowsOf(all.filter(({ gone, size, shown = 1 }) => gone < 1 && size > 2.4 && shown > .01), (
  { size, around, roll, luck, gone, hot, first, lit, shown = 1 }, { x, y, near },
) => [x, y, near, size, around, roll, luck, gone, hot, first ? -1 : 0, lit, shown]);
/** A low flame is a slender one. */
const tongueRows = (all: readonly Tongue[]) => rowsOf(all, (
  { long, leans, rises, curls, wide, torn, hot, luck, sways }, { x, y, near },
) => [x, y, near, long, leans, curls, Math.min(wide, .36 * long), torn, hot, luck, sways, rises]);
/** A half of the crown as its shader takes it: all its billows, how many these are, and the rectangle in which they lie. */
function halfOf(billows: readonly Billow[]) {
  const rows = billowRows(billows).subarray(0, MOST_BILLOWS * PUFF);
  const forms = new Float32Array(MOST_BILLOWS * PUFF);
  forms.set(rows);
  const room: [number, number, number, number] = [0, 0, 0, 0];
  for (let at = 0; at < rows.length; at += PUFF) {
    const [x, y, , size] = rows.subarray(at, at + 4);
    const reach = size * (1.24 + .2 * (1 - rows[at + 11]));
    if (at === 0) room.splice(0, 4, x, y, x, y);
    room.splice(0, 4, Math.min(room[0], x - reach), Math.min(room[1], y - reach), Math.max(room[2], x + reach), Math.max(room[3], y + reach));
  }
  return { forms, count: rows.length / PUFF, room };
}

/** All of it at a moment, in the order in which it is painted: the column and what burns on the ground, then the far half of the crown, the fire in the cup, and the near half before that. */
export function fireAt(t: number) {
  const [fires, flames] = [[...burning(t)], [...tongues(t)].filter(({ torn, long }) => torn < .9 && long > (t > 4.6 ? 11 : 2))];
  const [behind, before] = crown(t);
  const inColumn = ({ at: [, , up] }: Readonly<{ at: Spot }>) => up < along(HIGH, t) * .5;
  return {
    column: { billows: billowRows(fires.filter((one) => one.first || inColumn(one))), tongues: tongueRows(flames.filter(inColumn)) },
    far: halfOf(behind),
    cup: { billows: billowRows(fires.filter((one) => !one.first && !inColumn(one))), tongues: tongueRows(flames.filter((one) => !inColumn(one))) },
    near: halfOf(before),
  };
}

/** Where the light in the heart of the crown is, as the shader needs it: on the picture and how near to us, how large the ball of light is by which it begins, how clearly one sees that it cools from its rim and how wide the shaft has split it, how brightly it shines through the smoke, how clearly flames are seen in it, which at first is one white light, how steep the hills of the crown are and how wide the brush for its outline, for smoke is softer than fire, and how much of its edges the wind tears. */
export function heartAt(t: number) {
  const { x, y, near } = seen([0, 0, along(HIGH, t) * .86]);
  const smokes = smooth((t - 2.8) / 2);
  return { heart: [x, y, near], ball: [roundAt(t), smooth((t + .08) / .34) * (1 - smooth((t - .46) / .56)), 1 - smooth((t - .22) / .3)], core: along(CORE, t), flows: smooth((t - .14) / 1), steep: mix(mix(.16, .62, smooth((t - .4) / 1.3)), .52, smokes), edge: mix(1, 2.6, smokes), torn: smooth((t - 3.2) / 2.2) };
}

/** How far out the front of the dust is, in 亿里 along the ground. */
const frontAt = (age: number) => 20 + 188 * (1 - Math.exp(-age / 1.1)) + 8 * age;
/** The dust that rolls out over the ground as a few low banks, one behind the other: how far out the first of them is, how high they stand, how far in there is none yet, for how long they have rolled, how far they are eaten away and how much of them covers what lies under them. */
export function dustAt(t: number) {
  const age = t - .12;
  if (age <= 0 || age > 11) return undefined;
  return {
    front: frontAt(age), high: 8 + 9 * smooth(age / 1.7) + .5 * age, hole: mix(mix(roundAt(Math.min(t, .9)) * .96, .34 * along(WIDE, t), smooth((t - .75) / 1.1)), 112, smooth((t - 2.6) / 2.6)), age, gone: smooth((age - 2.4) / 6.5), amount: smooth((age - .30) / .45) * (1 - smooth((age - 4.4) / 3.6)),
  };
}
/** The crown as the river sees it: how high its middle hangs on the picture, how wide it is from there and how thick. */
export const crownAt = (t: number): readonly number[] => [along(HIGH, t) * RISE, along(WIDE, t) + .6 * along(THICK, t), along(THICK, t) + .5 * TILT * along(WIDE, t)];
