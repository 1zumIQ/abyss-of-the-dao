import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { BREATHES, type Land } from '../art/deer';
import type { Picture } from '../art/index';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { goesByChanged, landUnder, swellsOf } from '../life/deer';
import { createCity } from './city';
import { createDeer } from './deer';
import type { Device } from './device';
import { createDragon } from './dragon';
import { createFilms, type Pace, type Wanted } from './films';
import { createKun } from './kun';
import type { Look } from './look';
import type { Needs, Palette, WonderFrame, WonderPainter } from './painter';
import type { Pictures } from './pictures';
import type { Numbers } from './pipelines';
import type { Draw } from './recorder';
import { createVeins } from './veins';

/** Whoever is over a wonder for so many milliseconds is not only passing by. */
const STAYS_MS = 700;

const NOTHING: Needs = { pictures: [] };

/** The wonders on a painting, and all that they do to it. On a map that keeps `still` only what is a part of the picture shows, and nothing wakes. */
export function createWonders(device: Device, life: Lifetime, palette: Omit<Palette, 'films' | 'mesh'>, pictures: Pick<Pictures, 'holds' | 'answered'>, still: boolean) {
  const films = createFilms(device, life);
  const all: Palette = { ...palette, mesh: device.mesh, films };
  const [city, kun, deer] = [createCity(all), createKun(all), still ? undefined : createDeer(all)];
  const painters: Readonly<Partial<Record<WonderId, WonderPainter>>> = deer ? { veins: createVeins(all), city, dragon: createDragon(all), kun, deer } : { city, kun };
  const there = WONDER_IDS.flatMap((id) => { const painter = painters[id]; return painter ? [{ id, painter }] : []; });
  /** What each that is awake took in the last frame, and those of which something has shown since they were woken. */
  const taken = new Map<WonderId, Needs>();
  const begun = new Set<WonderId>();
  let [pointed, cameAt]: [string | null, number] = [null, 0];
  const FLAT = { sleeper: [...BREATHES.untouched], breath: [0, 0, 0], ...swellsOf(undefined) } as const satisfies Pick<Numbers<'scene'>, 'sleeper' | 'breath' | 'swells' | 'lifts'>;

  return {
    *prepare() { for (const { painter } of there) if (painter.prepare) yield* painter.prepare(); },
    asleep: (look: Look): readonly Picture[] => there.flatMap(({ painter }) => painter.asleep?.(look) ?? []),
    /** Has the films that a frame shows play, and gives the pictures that it takes. */
    needs(frame: WonderFrame): readonly Picture[] {
      if (still) return [];
      if (frame.pointed !== pointed) [pointed, cameAt] = [frame.pointed, frame.now];
      const [wanted, playing]: [Picture[], Wanted[]] = [[], []];
      for (const { id, painter } of there) {
        const needs = painter.needs?.(frame, id === pointed && frame.now - cameAt >= STAYS_MS) ?? NOTHING;
        if (frame.awake[id] !== undefined) taken.set(id, needs);
        else if (taken.delete(id)) begun.delete(id);
        wanted.push(...needs.pictures);
        if (needs.films) playing.push(...needs.films);
      }
      films.play(playing, frame.now);
      return wanted;
    },
    /** Whether a reader can wake one here. Not every browser can decode a film. */
    able: (id: WonderId) => !still && (films.able !== false || !painters[id]?.filmed),
    /** Whether time goes on for one that is awake, by what the last frame took. It waits for its first frame. */
    pace(id: WonderId): Pace {
      const { pictures: wanted, films: shows = [], waits } = taken.get(id) ?? NOTHING;
      if (!taken.has(id) || !device.ready(...painters[id]?.draws ?? [])) return 'waits';
      const paces = shows.map((each) => films.pace(each));
      // Once something of it has shown it goes on without what cannot be had.
      if (paces.includes('ends') && !begun.has(id)) return 'ends';
      if (waits) {
        if (wanted.some((picture) => pictures.answered(picture) && !pictures.holds(picture))) return 'ends';
        if (!wanted.every((picture) => pictures.holds(picture))) return 'waits';
      }
      if (paces.includes('waits')) return 'waits';
      if (shows.some(({ at }) => at >= 0)) begun.add(id);
      return 'goes';
    },
    /** How the land over the deer lies that the tiles show, and while that is up how far the haze goes by the maps of the changed one. */
    lands({ land, awake: { deer: since } }: Pick<WonderFrame, 'land' | 'awake'>): Readonly<{ land: Land; changes?: number }> {
      const awake = since === undefined ? undefined : { since, from: land };
      return awake ? { land: landUnder(awake), changes: goesByChanged(awake) } : { land };
    },
    /** How dark it is around the deer, what the scene has to know of the land over that, and how hard the wind blows against the weather over the city. */
    dusk: (frame: WonderFrame) => deer?.dusk(frame) ?? 0,
    moves: (frame: WonderFrame) => deer?.moves(frame) ?? FLAT,
    get headwind() { return city.wind; },
    ground(draw: Draw, frame: WonderFrame) { for (const { painter } of there) painter.ground?.(draw, frame); },
    paint(draw: Draw, frame: WonderFrame) { for (const { painter } of there) painter.paint?.(draw, frame); },
    over(draw: Draw, frame: WonderFrame) { for (const { painter } of there) painter.over?.(draw, frame); },
  };
}
