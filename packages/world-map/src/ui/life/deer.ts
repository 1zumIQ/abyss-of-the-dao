import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { MOST_SWELLS, SCENES, SWELLS, type Keys, type Land, type Scene } from '../art/deer';
import type { Playing } from '../art/films';
import { clamp, smooth } from '../math';

/**
 * What happens once a reader has pressed the ground over the sleeper. It grows dark and the ground trembles. The beast rises: the first time out of the forest, whose ground tears open along its back; later
 * from where it has lain since, for the mountain there is its own body. It stands, looks out over the sea and shakes pollen from its crown. Then it kneels, lets its weight down and lays its head over the sea,
 * and the light comes back.
 */

/** Seconds in which it grows dark, in which the beast stands, and in which the light comes back. */
export const [DARKENS, STANDS, DAWNS] = [1, 7.6, 2.6];
/** What is going on, and for how many seconds already. */
export type Act = Readonly<{ name: 'darkens' | 'stands' | 'dawns' | Scene; time: number }>;
/** A beast that a reader woke so many seconds ago, and the land from which it rose. */
export type Awake = Readonly<{ since: number; from: Land }>;

/** The one that is up, by how many seconds ago it was woken and how the land lay then. */
export const awakeOf = ({ awake: { deer: since }, land }: Readonly<{ awake: Readonly<{ deer?: number }>; land: Land }>): Awake | undefined => (since === undefined ? undefined : { since, from: land });

/** The scene in which it gets up. */
export const risesFrom = (from: Land): Scene => (from === 'untouched' ? 'rise' : 'wake');
const actsFrom = (from: Land): readonly (readonly [name: Act['name'], seconds: number])[] => {
  const rises = risesFrom(from);
  return [['darkens', DARKENS], [rises, SCENES[rises]], ['stands', STANDS], ['lie', SCENES.lie], ['dawns', DAWNS]];
};
/** How many seconds it is awake. */
export const wakesFor = (from: Land) => actsFrom(from).reduce((sum, [, seconds]) => sum + seconds, 0);
/** What it does so many seconds after it was woken, or nothing once it sleeps again. */
export function actOf({ since, from }: Awake): Act | undefined {
  let time = since;
  for (const [name, seconds] of actsFrom(from)) {
    if (time < seconds) return { name, time };
    time -= seconds;
  }
  return undefined;
}
/**
 * Seconds in which one picture of the beast comes over another that shows it alike, and in which that one then goes from under it. **It has to be at rest all the while**, or one would see it twice, and
 * neither may be missing: at its soft edge one sees through to what lies beneath.
 */
export const HANDS_OVER = 0.27;
/** How far the one has come so many seconds after that began, and how much of the other is left. */
export const handover = (seconds: number) => [smooth(seconds / HANDS_OVER), 1 - smooth(seconds / HANDS_OVER - 1)] as const;

/** Seconds in which what was filmed around it drifts off once it stands. */
export const AIRS = 0.9;
/**
 * The films that show it at a moment, in the order in which they lie over each other, and how much shows of each. One rests on its first picture before anything moves, and on its last one until something else has taken its place.
 * While it stands the picture of that comes under the last of them.
 */
export function filmsOf(awake: Awake): readonly (Playing & Readonly<{ opacity: number }>)[] {
  const act = actOf(awake);
  if (!act) return [];
  const { name, time } = act;
  const rises = risesFrom(awake.from);
  const [comes, left] = handover(time);
  /** The film in which it lies down, so many seconds after that has begun to come over the beast that stands. */
  const lies = (since: number) => ({ film: 'deer-lie', at: Math.min(since, 0), opacity: handover(since)[0] } as const);
  const stood = STANDS - 2 * HANDS_OVER;
  switch (name) {
    // The first picture lies there unseen, so that nothing has to be made ready for it while the ground breaks.
    case 'darkens': return [{ film: `deer-${rises}`, at: 0, opacity: 0 }];
    case 'rise': case 'wake': return [{ film: `deer-${name}`, at: time, opacity: name === 'wake' ? comes : 1 }, lies(time - SCENES[name] - stood)];
    case 'stands': {
      const airs = 1 - smooth((time - HANDS_OVER) / AIRS);
      return [...(airs > 0 ? [{ film: `deer-${rises}`, at: SCENES[rises], opacity: airs } as const] : []), lies(time - stood)];
    }
    case 'lie': return [{ film: 'deer-lie', at: time, opacity: 1 }];
    case 'dawns': return left > 0 ? [{ film: 'deer-lie', at: SCENES.lie, opacity: left }] : [];
  }
}

/** How the land lies that the map paints under all of it. The changed one has the beast on it, so it shows only while that lies there: until a film has taken its place, and once the last film gives way. */
export function landUnder(awake: Awake): Land {
  const act = actOf(awake);
  const lies = act?.name === 'darkens' || (act?.name === 'wake' && act.time < 2 * HANDS_OVER);
  return !act || act.name === 'dawns' || (lies && awake.from === 'changed') ? 'changed' : 'untouched';
}

/** How far the haze goes by the maps of the land that the beast has left behind, from 0 to 1: not at all while it is shown by itself, for then the sky behind it is free. */
export function goesByChanged(awake: Awake): number {
  const { name, time } = actOf(awake) ?? { name: 'dawns', time: DAWNS };
  if (name === 'dawns') return smooth(time / 0.7);
  return awake.from === 'untouched' ? 0 : name === 'darkens' ? 1 : name === 'wake' ? 1 - smooth((time - 0.45) / 0.7) : 0;
}

/** The numbers of a track at a time, at ease in each of its keys and never beyond them. */
export function along(keys: Keys, time: number): number {
  const next = keys.findIndex(([at]) => at > time);
  if (next <= 0) return keys[next === 0 ? 0 : keys.length - 1][1];
  const slope = (index: number) => (keys[index + 1][1] - keys[index][1]) / (keys[index + 1][0] - keys[index][0]);
  /** How fast it passes a key: not at all where it turns back or stays, and nearer to the slower side otherwise. */
  const pace = (index: number) => {
    if (index === 0 || index === keys.length - 1) return 0;
    const [before, after] = [slope(index - 1), slope(index)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [[from, low], [to, high]] = [keys[next - 1], keys[next]];
  const [long, share] = [to - from, (time - from) / (to - from)];
  const rest = 1 - share;
  return (1 + 2 * share) * rest ** 2 * low + share * rest ** 2 * long * pace(next - 1) + share ** 2 * (3 - 2 * share) * high - share ** 2 * rest * long * pace(next);
}

/** The ground never swells quite evenly: how strongly it trembles, how fast in radians a second, and how much ahead. **The films were made over a ground that trembles exactly so.** */
export const TREMBLES = [[0.035, 61, 0], [0.03, 83, 1]] as const;
/** Where the ground is swollen just now: for each of `MOST_SWELLS` its middle and its reach, and how far it is lifted, in 亿里. */
export function swellsOf(act: Act | undefined): Readonly<{ swells: readonly number[]; lifts: readonly number[] }> {
  const all = act && act.name in SWELLS ? SWELLS[act.name as Scene] : [];
  const time = act?.time ?? 0;
  const rows = Array.from({ length: MOST_SWELLS }, (_, index) => {
    const swell = all[index];
    if (!swell) return { row: [0, 0, 1, 1], lift: 0 };
    const trembles = TREMBLES.reduce((sum, [share, fast, ahead]) => sum + share * Math.sin(time * fast + ahead), 0);
    return { row: [along(swell.east, time), swell.north, ...swell.reach], lift: along(swell.high, time) * (1 + trembles) };
  });
  return { swells: rows.flatMap(({ row }) => row), lifts: rows.map(({ lift }) => lift) };
}

/** How dark it is, from 0 to 1. */
export function duskOf(act: Act | undefined): number {
  if (act?.name === 'darkens') return smooth(act.time / DARKENS);
  return act?.name === 'dawns' ? 1 - smooth(act.time / DAWNS) : Number(act !== undefined);
}

/** How far it has opened its eye while it stands, with a blink as it looks out. */
export function opensOf(act: Act | undefined): number {
  if (act?.name !== 'stands') return 0;
  const blinks = smooth((act.time - 3.6) / 0.16) * smooth((4.16 - act.time) / 0.3);
  return smooth((act.time - 0.2) / 1.3) * (1 - blinks) * smooth((STANDS - 0.15 - act.time) / 0.9);
}

/** How long ago the first pollen came off its crown: as it shakes that, or once it stands. */
export const shedsFor = ({ since, from }: Awake) => since - DARKENS - (from === 'untouched' ? 7.7 : SCENES.wake + 0.5);

/** How hard the ground shakes. */
export function quakeOf(act: Act | undefined): number {
  if (!act) return 0;
  const { name, time } = act;
  const after = (moment: number, fades: number) => (time < moment ? 0 : Math.exp(-(time - moment) / fades));
  const during = (from: number, to: number) => smooth((time - from) / 0.5) * smooth((to - time) / 0.6);
  switch (name) {
    case 'darkens': return 0.55 * smooth(time / DARKENS);
    case 'rise': return 0.55 * smooth((2.6 - time) / 0.8) + 0.95 * during(2.4, 5) + 1.9 * after(4.74, 0.34) + 0.35 * during(5.2, 7);
    // Its knee, its breast and its chin strike one after another.
    case 'lie': return 0.4 * during(1.6, 3.5) + 0.5 * after(2.44, 0.22) + 1.8 * after(3.4, 0.38) + 0.9 * after(4.9, 0.32);
    case 'wake': return 0.3 * during(0.6, 2.2) + 0.75 * during(2.2, 4.3) + 1.5 * after(3.96, 0.34);
    default: return 0;
  }
}

/** The ground that shows all of it. */
export const FRAMED: Extent = [3330, 790, 5910, 3240];
/** It darkens the land and shakes the ground around it: in full up to so many 亿里 from its middle, and not at all from so many on. */
export const FELT = { at: [(FRAMED[0] + FRAMED[2]) / 2, (FRAMED[1] + FRAMED[3]) / 2], full: 3000, none: 4500 } as const;
/** How much of that is felt at a spot, from 0 to 1. */
const feltAt = ([east, north]: Point) => smooth((FELT.none - Math.hypot(east - FELT.at[0], north - FELT.at[1])) / (FELT.none - FELT.full));
export const DEER_COURSE = {
  lasts: wakesFor, shot: { view: () => ({ bounds: FRAMED }), enters: 2, leaves: 2.8 },
  quake: (since: number, from: Land, at: Point) => quakeOf(actOf({ since, from })) * feltAt(at), dusk: (since: number, from: Land, at: Point) => duskOf(actOf({ since, from })) * feltAt(at), changes: true,
} as const;

/** How far the land over the sleeper rises with a breath, in 亿里, and the seconds from one to the next. */
export const HEAVES = 7.5;
const BREATH = 9.4;
/** How full its lungs are while it sleeps, from 0 to 1: in, slowly out, and a rest. */
export function breathAt(clock: number): number {
  const at = (clock / BREATH) % 1;
  return at < 0.38 ? smooth(at / 0.38) : 1 - smooth((at - 0.42) / 0.46);
}
/** It holds its breath from when it is woken until it sleeps again. */
export const breathesIn = (act: Act | undefined) => (act === undefined ? 1 : act.name === 'dawns' ? clamp(act.time / DAWNS) : act.name === 'darkens' ? 1 - smooth(act.time / 0.7) : 0);
