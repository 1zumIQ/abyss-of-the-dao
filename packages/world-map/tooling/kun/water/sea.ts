import { dropAt, dropsOff, type Spray } from './drops';
import type { DropForm, Pool, Puff, SheetForm } from './forms';
import { between, smoothstep, type Seen } from './numbers';
import { poolAt, type Span, type Stirred } from './pools';
import { formOf, type Sheet } from './sheet';

/** A wash of mist: where it is seen, half as wide and as high as it is, where it drifts in a second, how strong and light it is, and which place it takes among the sheets. */
type Mist = Readonly<{ middle: Seen; wide: Seen; drifts: Seen; life: Span; strong: number; light: number; order: number }>;
/** Where the Kun goes through the sea at a time: how far to the east of the crossing, half as wide as it is there, and how far it reaches towards the viewer. And how far to its sides the water lies before it, for its fins are nearer than that, and how far that has climbed up on it, of 1. */
type Waist = readonly [time: number, east: number, wide: number, near: number, aside: number, clings: number];
/** Everything there is in a film, and when. */
export type Sea = Readonly<{
  sheets: readonly Sheet[]; sprays: readonly Spray[]; pools: readonly Stirred[]; mists: readonly Mist[];
  /** The Kun as long as the sea lies before it, moment after moment. */
  waists?: readonly Waist[];
}>;

/** What is painted together: a sheet or drops, before the Kun or behind it. Its place is told among all, whether before the Kun or not. */
export type Group = Readonly<{ order: number; near: boolean; sheet?: SheetForm; drops: readonly DropForm[] }>;
/** All that there is at a moment. */
export type Moment = Readonly<{
  /** As it is, half a picture earlier, and half a picture later: the same groups each time, with as many drops. */
  groups: readonly (readonly Group[])[];
  /** How the sea is stirred, as it is at these three moments too. There are as many of these as the sea has, though some may not be there just then. */
  pools: readonly (readonly Pool[])[];
  mists: readonly Readonly<{ order: number; puff: Puff }>[];
  /** Where the Kun goes through the sea, if that lies before it. */
  waist?: Waist;
}>;

const puffAt = ({ middle, wide, drifts, life: [first, greatest, gone], strong, light }: Mist, time: number, seed: number): Puff => {
  const [age, comes, goes] = [time - first, smoothstep(first, greatest, time), smoothstep(greatest, gone, time)];
  const size = 0.55 + 0.45 * comes + 0.35 * goes;
  return { middle: [middle[0] + drifts[0] * age, middle[1] + drifts[1] * age], wide: [wide[0] * size, wide[1] * size], strong: strong * comes * (1 - goes), light, age, seed };
};

/** All that is before the Kun lies so much higher than the rest. */
const NEAR = 1000;
/** The place of what of the sea itself is before the Kun: below all else that is. */
export const SEA_BEFORE = NEAR / 2;
/** The place of the drops behind the Kun and of those before it. */
const SPRAY = [-140, NEAR + 60] as const;
/** Tells what there is of a sea at any time. Its film shows so many pictures in a second. */
export function momentsOf({ sheets, sprays, pools, mists, waists = [] }: Sea, pace: number) {
  const drops = sprays.flatMap(dropsOff);
  return (time: number): Moment => {
    const moments = [0, -0.5, 0.5].map((later) => time + later / pace);
    const there = sheets.filter(({ life }) => Math.fround(life[0]) < time && time < Math.fround(life[3]));
    /** The drops on one side of the Kun. One that is not there at all three moments could not be told how it goes. */
    const flying = [false, true].map((near) => drops.filter((drop) => drop.near === near).map((drop) => moments.map((at) => dropAt(drop, at)))
      .filter((each): each is DropForm[] => each.every(Boolean)));
    const next = waists.findIndex(([at]) => at > time);
    return {
      waist: next > 0 ? between(waists[next - 1], waists[next], (time - waists[next - 1][0]) / (waists[next][0] - waists[next - 1][0])) : undefined,
      groups: moments.map((at, moment) => [
        ...there.map((sheet): Group => ({ order: sheet.order + (sheet.near ? NEAR : 0), near: sheet.near, sheet: formOf(sheet, at), drops: [] })),
        ...flying.map((each, side): Group => ({ order: SPRAY[side], near: side === 1, drops: each.map((forms) => forms[moment]) })),
      ]),
      pools: moments.map((at) => pools.map((pool, index) => poolAt(pool, at, pace, index * 57 + 11))),
      mists: mists.map((mist, index) => ({ order: mist.order, puff: puffAt(mist, time, index * 23 + 7) })),
    };
  };
}
