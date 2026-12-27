import type { Point } from '@daoyuan/world-map/atlas';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { chance, clamp, smooth } from '../math';
import { CITY_TIME, cityViewAt } from './city';
import { CROSSING, passageAt } from './kun';
import { VEIN_TIME, veinViewAt } from './veins';

/**
 * What happens when a reader wakes a wonder, in seconds. The fire in its eyes runs through the whole body (`runs`), burns there, and sinks back again from the far end (`sinks`); then the last embers cool
 * and the eyes go out (`dims`). `sleeps` is when nothing is left of it.
 */
export const WAKING = { runs: [0.4, 3.6], sinks: [8.4, 12.4], dims: 13, sleeps: 17 } as const;
/** Seconds in which the flames die at a spot once the fire sinks there, and in which the embers under them do. */
export const [DIES, COOLS] = [1.6, 4.2];

/** Every how many seconds, about, there is a glimmer in the eyes of a wonder that sleeps, how long that lasts, and how strong it is. */
const [GLIMMERS, LASTS, FAINT] = [34, 7, 0.34];
/** How much of its glow an eye has while nobody is there to see it burn. */
export function glimmerAt(clock: number): number {
  const beat = Math.floor(clock / GLIMMERS);
  const age = clock - (beat + 0.6 * chance(beat, 41)) * GLIMMERS;
  return FAINT * smooth(age / (LASTS * 0.45)) * smooth((LASTS - age) / (LASTS * 0.55));
}

/** How much later fire gets to a spot for each 亿里 that this lies beside the spine, and how far beside it still counts as on it. */
const [ASIDE, UPON] = [0.45, 54];
/** How late the fire that runs down a spine gets to a spot, from 0 where that begins to 1 at its end. The map under the picture of the embers says the same. */
export function lateAlong(spine: readonly Point[]): (spot: Point) => number {
  let whole = 0;
  const steps = spine.slice(1).map(([east, north], joint) => {
    const [x, y] = spine[joint];
    const [across, up] = [east - x, north - y];
    const step = { x, y, across, up, from: whole, long: Math.hypot(across, up) };
    whole += step.long;
    return step;
  });
  return ([east, north]) => {
    const near = steps.map(({ x, y, across, up, from, long }) => {
      const share = clamp(((east - x) * across + (north - y) * up) / long ** 2);
      return { gone: from + share * long, aside: Math.hypot(east - x - across * share, north - y - up * share) };
    }).reduce((a, b) => (b.aside < a.aside ? b : a));
    return clamp((near.gone + (near.aside - UPON) * ASIDE) / whole);
  };
}

/** Time on the scene clock, by wonder. A press is remembered only by the stage. */
export type WonderTimes = Partial<Record<WonderId, number>>;

/** The same end time governs the shot, the painting and when a press can start another scene. */
export const SHOTS = {
  kun: { view: passageAt, enter: 1.64, leave: CROSSING - 3.15, end: CROSSING, resumeHover: true },
  city: { view: cityViewAt, enter: 1.75, leave: CITY_TIME.out, end: CITY_TIME.end, resumeHover: false },
  veins: { view: veinViewAt, enter: 1.36, leave: VEIN_TIME.clear, end: VEIN_TIME.end, resumeHover: false },
} as const;
export type Framed = keyof typeof SHOTS;
export const hasShot = (id: WonderId): id is Framed => id in SHOTS;

/** A finished shot returns the exact starting view and releases the label it covered. */
export function shotAt(id: Framed, since: number | undefined, aspect: number) {
  const { view, enter, leave, end } = SHOTS[id];
  const t = since ?? 0;
  const { bounds, behind } = view(t, aspect);
  return { bounds, behind: since === undefined ? null : behind, share: smooth(t / enter) * smooth((end - t) / (end - leave)) };
}

const ASLEEP: Readonly<WonderTimes> = {};

/** The camera, labels, painters and subsequent presses use the same clock. Most frames share the idle result. */
export function awakeAt(clock: number, pressed: Readonly<WonderTimes>): Readonly<WonderTimes> {
  let awake: WonderTimes | undefined;
  for (const id of WONDER_IDS) {
    const start = pressed[id];
    if (start === undefined) continue;
    const since = clock - start;
    if (since >= 0 && (id === 'dragon' ? since <= WAKING.sleeps : since < SHOTS[id].end)) (awake ??= {})[id] = since;
  }
  return awake ?? ASLEEP;
}
