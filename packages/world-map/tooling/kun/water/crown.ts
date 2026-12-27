import { clamp, mix } from '@daoyuan/world-map/ui/tooling';
import { diceOf } from './dice';
import type { Dark } from './forms';
import { degrees, plus, smoothstep, times, wayOf, type Spot } from './numbers';
import { middleOf, PLAIN, surge, wave, type CrownRing, type Life, type Told, type Traced, type Wave } from './wave';

/**
 * A crown of water that opens round a spot of the sea. Below it is a wall round a ring, which leans outwards and breaks
 * along its rim, and hooks or tongues grow out of that. Its foot runs outwards while it rises.
 */
export type Crown = CrownRing & Readonly<{
  /** How far from the middle its foot stands when it is open. */
  radius: number;
  life: Life;
  /** How large everything about it is, beside the great crown of the dive, and how far it is thrown when it falls. */
  scale: number;
  thrown: number;
}>;

/** The sea within it, all but black, which reaches to its foot. */
export function pitOf(crown: Crown, time: number, seed: number): Dark {
  const { radius, begins, scale, life: [comes, stands, falls, gone] } = crown;
  const ran = surge(clamp(((time - comes) / (stands - comes)) * 1.08));
  const goes = smoothstep(falls + 0.2, gone + 0.9, time);
  return {
    middle: plus(middleOf(crown, ran), [0, 46 * scale]), reach: radius * mix(begins, 1, ran) + 34 * scale + 260 * goes,
    strong: smoothstep(comes, mix(comes, stands, 0.35), time) * (1 - goes), deep: 1, seed,
  };
}

type OnCrown = readonly (readonly [aside: number, out: number, up: number])[];
/** A strand on it, spot by spot: how far beside a bearing each is, how far outwards of the foot, and how high. */
const strandOn = ({ middle, radius }: Crown, bearing: number, spots: OnCrown) => spots.map(([aside, out, up]): Spot => (
  [...plus(middle, times(wayOf(bearing + aside), radius + out)), up]));
/** The life of a part of it that comes and goes so many seconds late, but is not as late at its greatest moment. */
const lifeOf = ([comes, stands, falls, gone]: Life, late: number): Life => (
  [comes + late, stands + 0.6 * late, falls + 0.6 * late, gone + late]);
const isNear = (bearing: number, below = 0) => Math.sin(degrees(bearing)) < below;

type Piece = Readonly<{
  from: number; to: number; high: readonly [atFrom: number, atTo: number]; out: number; twist: number; late?: number;
}>;
/**
 * A piece of the wall round it. `from` and `to` are bearings, `high` is how high it stands at both, `out` how far the
 * rim leans outwards, and `twist` how far beside its foot the rim is, so that the water sweeps up it aslant.
 */
export function wallOf(crown: Crown, { from, to, high, out, twist, late = 0, ...told }: Piece & Told): Wave {
  const { scale } = crown;
  const edge = (bearing: number, up: number) => strandOn(crown, bearing, [
    [-twist, 0, 0], [-0.72 * twist, 0.12 * out, 0.38 * up], [-0.34 * twist, 0.42 * out, 0.74 * up], [0, out, up],
  ]);
  const near = isNear((from + to) / 2);
  return {
    ...PLAIN, crown, wall: true, outer: edge(from, high[0]), inner: edge(to, high[1]), life: lifeOf(crown.life, late),
    rolls: 0, gathers: 70 * scale, thrown: 0.9 * crown.thrown, bulge: 0, beak: 0, ragged: 2.6,
    claws: 26, drops: 16, fades: 0.10, near,
    ...(near
      ? { over: 135, radius: 44 * scale, claw: 84 * scale, sinks: 0.04, light: 0.05, ridge: 0.3, foam: 0.76 }
      : { over: 52, radius: 40 * scale, claw: 92 * scale, sinks: 0.20, light: 0, ridge: 0.2, foam: 0.82 }),
    ...told,
  };
}

/** What tongues and hooks have in common: they stand on the ring, a moment later than its wall, and roll over. */
const tornFrom = (crown: Crown, late: number) => {
  const [comes, stands, falls, gone] = lifeOf(crown.life, late);
  return {
    crown, life: [comes + 0.04, stands + 0.04, falls + 0.04, gone + 0.04],
    gathers: 70 * crown.scale, thrown: 1.1 * crown.thrown, bulge: 0, radius: 62 * crown.scale, hollow: 0.5, light: 0.05,
  } as const;
};
type Late = Readonly<{ late?: number }>;
/** A tongue of it, traced as it is seen when the crown is open. */
export const tongueOf = (crown: Crown, { late = 0, ...told }: Traced & Told<'rolls'> & Late) => wave({
  ...tornFrom(crown, late), claws: 14, claw: 92 * crown.scale, drops: 9, fades: 0.22, sinks: 0.08, ...told,
});
type Hook = Readonly<{ bearing: number; wide: number; leans: number; out: number; high: number; late: number }>;
/**
 * A hook. `bearing` is where it stands, `wide` half of what it takes of the ring in degrees, and `leans` how far its
 * crest is beside that. Its strands begin on the wall, here and there, so that it is one with it.
 */
function hookOf(crown: Crown, { bearing, wide, leans, out, high, late, order, ...told }: Hook & Told<'rolls'>): Wave {
  const { scale } = crown;
  // Its outer strands are on the side from which it comes.
  const side = Math.sin(degrees(told.rolls - bearing)) > 0 ? -wide : wide;
  const edge = (spots: OnCrown) => strandOn(crown, bearing, spots.map(([across, along, up], index) => (
    [across + leans * [0, 0.10, 0.42, 1][index], 2 * scale + out * along, high * up])));
  const near = isNear(bearing, -0.12);
  return {
    ...PLAIN, ...tornFrom(crown, late), claw: 112 * scale, fades: 0.42, sinks: 0.06, near,
    outer: edge([[side, 0.02, 0.16], [0.86 * side, 0.15, 0.46], [0.60 * side, 0.46, 0.80], [0.36 * side, 1, 1]]),
    inner: edge([[-side, 0.02, 0.14], [-0.84 * side, 0.15, 0.42], [-0.58 * side, 0.46, 0.70], [-0.36 * side, 1, 0.86]]),
    order: order - 300 * Math.sin(degrees(bearing)) - 200 + (near ? 420 : 0), ...told,
  };
}

type Low = Readonly<{ high: number; seed: number; order?: number }>;
/** All of a crown with low hooks all round: what the Kun breaks through, on its way out and in. */
export function lowCrown(crown: Crown, { high, seed, order = 0 }: Low): readonly Wave[] {
  const walls = [
    { from: 206, to: 84, high: [0.62 * high, 0.66 * high], twist: 24, order: -700 },
    { from: -30, to: 97, high: [0.56 * high, 0.66 * high], twist: -24, order: -690 },
    // The Kun must not be seen through it, so close to the body it is solid from the sea on.
    { from: 188, to: 276, high: [0.60 * high, 0.52 * high], twist: -28, order: 20, fades: 0 },
    { from: -4, to: -92, high: [0.58 * high, 0.50 * high], twist: 28, order: 22, fades: 0 },
  ] as const;
  // Those on the left roll to the left and those on the right to the right, and those before it towards the viewer too.
  const hooks = [
    [100, 180], [70, 0], [130, 180], [42, 0], [158, 182], [14, -2],
    [186, 186], [-14, -8], [214, 196], [-42, -22], [244, 212], [-74, -44],
  ] as const;
  const dice = diceOf(seed);
  return [
    ...walls.map((wall, index) => wallOf(crown, {
      ...wall, out: 52, claws: 18, drops: 4, order: order + wall.order, seed: seed + index,
    })),
    ...hooks.map(([bearing, rolls], index) => hookOf(crown, {
      bearing: bearing + dice.between(-5, 5), wide: dice.between(17, 22),
      leans: (Math.cos(degrees(rolls)) < 0 ? 1 : -1) * dice.between(5, 11), out: dice.between(60, 110),
      high: high * dice.between(0.86, 1.18) * (1 - 0.22 * Math.max(0, -Math.sin(degrees(bearing)))), rolls,
      late: dice.between(0, 0.08), hue: dice.between(-0.4, 0.4), radius: 62 * crown.scale * dice.between(0.9, 1.35),
      claws: 9, drops: 3, order, seed: seed + 10 + index,
    })),
  ];
}
