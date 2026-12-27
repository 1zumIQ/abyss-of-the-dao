import { mix } from '@daoyuan/world-map/ui/tooling';
import { pitOf, type Crown } from './crown';
import type { Dark, Drop, Fan, Puff, Ring } from './forms';
import { plus, smoothstep, times, type Place, type Seen } from './numbers';
import { dropAt, splashesOf } from './splash';
import { swellAt, wakeAt, type Swell, type Wake } from './swell';
import { fansOf, type Wave } from './wave';

/** When something comes, is at its greatest and is gone, in seconds after the press. */
type Life = readonly [comes: number, greatest: number, gone: number];
/** Thin rings that run outwards: where and when they begin, how strong and how fast they are. */
type Rings = Readonly<{ middle: Place; at: number; strong: number; fast: number }>;
/** Dark water under all the rest: how far it reaches at first and at last, and how strong it is. */
type Depth = Readonly<{ middle: Place; life: Life; reach: readonly [first: number, last: number]; strong: number }>;
/** A wash of mist: where it is seen, how wide it is, where it drifts, how strong and light, and what it lies before. */
type Mist = Readonly<{
  middle: Seen; wide: Seen; drifts: Seen; life: Life; strong: number; light: number; before: number;
}>;
/** Everything there is in a film, and when. Under each crown the sea is all but black. */
export type Sea = Readonly<{
  waves: readonly Wave[];
  swells: readonly Swell[];
  wakes: readonly Wake[];
  crowns: readonly Crown[];
  rings: readonly Rings[];
  darks: readonly Depth[];
  mists: readonly Mist[];
}>;

/** All that there is at a moment. */
export type Moment = Readonly<{
  /** The waves, swells and wakes: as they are, half a picture earlier, and half a picture later. */
  fans: readonly (readonly Fan[])[];
  /** The drops behind the Kun, and those before it. */
  drops: readonly (readonly Drop[])[];
  /** As many of these as the sea has, though some may not be there just then. */
  darks: readonly Dark[];
  rings: readonly Ring[];
  /** The mist, by what it lies before. */
  washes: readonly Readonly<{ before: number; puffs: readonly Puff[] }>[];
}>;

/** How strong something is that comes, is at its greatest and goes. */
const strengthAt = ([comes, greatest, gone]: Life, time: number) => (
  smoothstep(comes, greatest, time) * (1 - smoothstep(greatest, gone, time)));
const depthAt = ({ middle, life, reach, strong }: Depth, time: number, seed: number): Dark => ({
  middle, reach: mix(...reach, smoothstep(life[0], life[2], time)), strong: strong * strengthAt(life, time),
  deep: 0, seed,
});
const puffAt = ({ middle, wide, drifts, life, strong, light }: Mist, time: number, seed: number): Puff => {
  const [age, comes, goes] = [time - life[0], smoothstep(life[0], life[1], time), smoothstep(life[1], life[2], time)];
  return {
    middle: plus(middle, times(drifts, age)), wide: times(wide, 0.55 + 0.45 * comes + 0.35 * goes),
    strong: strong * strengthAt(life, time), light, age, seed,
  };
};

/** Tells what there is of a sea at any time. Its film shows so many pictures in a second. */
export function momentsOf({ waves, swells, wakes, crowns, rings, darks, mists }: Sea, pace: number) {
  const splashes = waves.flatMap(splashesOf);
  const layers = [...new Set(mists.map(({ before }) => before))];

  /** What is there now, as it is at another time. */
  const fansAt = (time: number, now: number) => {
    const isThere = ({ life }: Readonly<{ life: readonly number[] }>) => (
      Math.fround(life[0]) < now && now < Math.fround(life[life.length - 1]));
    return [
      ...waves.filter(isThere).flatMap((wave) => fansOf(wave, time)),
      ...swells.filter(isThere).map((swell) => swellAt(swell, time)),
      ...wakes.filter(isThere).flatMap((wake) => wakeAt(wake, time)),
    ];
  };
  const dropsAt = (time: number, near: boolean) => (
    splashes.flatMap((splash) => (splash.near === near ? dropAt(splash, time) ?? [] : [])));
  return (time: number): Moment => ({
    fans: [0, -0.5, 0.5].map((later) => fansAt(time + later / pace, time)),
    drops: [dropsAt(time, false), dropsAt(time, true)],
    darks: [
      ...darks.map((dark, index) => depthAt(dark, time, index * 57 + 11)),
      ...crowns.map((crown, index) => pitOf(crown, time, index * 41 + 3)),
    ],
    rings: rings.map(({ at, ...ring }, index) => ({ ...ring, age: time - at, seed: index * 31 + 5 })),
    washes: layers.map((layer) => ({
      before: layer,
      puffs: mists.flatMap((mist, index) => (mist.before === layer ? [puffAt(mist, time, index * 23 + 7)] : [])),
    })),
  });
}
