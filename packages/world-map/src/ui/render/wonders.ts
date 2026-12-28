import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { BREATHES } from '../art/deer';
import type { Picture } from '../art/index';
import { changedBy, onceForAll, type Changed } from '../art/lands';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { swellsOf } from '../life/deer';
import { createAlchemy } from './alchemy';
import { createApe } from './ape';
import { createArmy } from './army';
import { createBargain } from './bargain';
import { createBottle } from './bottle';
import { createCity } from './city';
import { createDeer, type Moves } from './deer';
import { createDesk } from './desk';
import type { Device } from './device';
import { createDragon } from './dragon';
import { createFalls } from './falls';
import { createFeather } from './feather';
import { createFilms, type Pace, type Wanted } from './films';
import { createFox } from './fox';
import { createHundred } from './hundred';
import { createKun } from './kun';
import { latest, type Look } from './look';
import { createMonk } from './monk';
import { createMoons } from './moons';
import type { Needs, Palette, WonderFrame, WonderPainter } from './painter';
import type { Pictures } from './pictures';
import { createRabbit } from './rabbit';
import type { Draw } from './recorder';
import { createShed } from './shed';
import { createSunset } from './sunset';
import { createTenth } from './tenth';
import { createVeins } from './veins';
import { createWeb } from './web';

/** Whoever is over a wonder for so many milliseconds is not only passing by. */
const STAYS_MS = 700;

const NOTHING: Needs = { pictures: [] };

/** The wonders on a painting, and all that they do to it. On a map that keeps `still` only what is a part of the picture shows, and nothing wakes. */
export function createWonders(device: Device, life: Lifetime, palette: Omit<Palette, 'films' | 'mesh'>, pictures: Pick<Pictures, 'holds' | 'answered'>, still: boolean) {
  const films = createFilms(device, life);
  const all: Palette = { ...palette, mesh: device.mesh, films };
  const tenth = createTenth(all, device.ready);
  const [city, kun, deer] = [createCity(all), createKun(all), still ? undefined : createDeer(all)];
  const resting = {
    city, kun, monk: createMonk(all), moons: createMoons(all), alchemy: createAlchemy(all, still),
    sunset: createSunset(all), fox: createFox(all, still), rabbit: createRabbit(all, still), shed: createShed(all, still),
    bargain: createBargain(all, still), bottle: createBottle(all, still),
    feather: createFeather(all), ape: createApe(all, still), desk: createDesk(all, still),
  };
  const painters: Readonly<Partial<Record<WonderId, WonderPainter>>> = deer
    ? {
      ...resting, veins: createVeins(all), dragon: createDragon(all), deer, army: createArmy(all), web: createWeb(all),
      tenth, falls: createFalls(all), hundred: createHundred(all),
    }
    : resting;
  const there = WONDER_IDS.flatMap((id) => { const painter = painters[id]; return painter ? [{ id, painter }] : []; });
  /** What each that is awake took in the last frame, and those that have had all without which they cannot begin. */
  const taken = new Map<WonderId, Needs>();
  const begun = new Set<WonderId>();
  let [pointed, cameAt]: [string | null, number] = [null, 0];
  const FLAT = { sleeper: [...BREATHES.untouched], breath: [0, 0, 0], ...swellsOf(undefined) } as const satisfies Moves;

  const asleepAt = (look: Look, changed: Changed): readonly Picture[] => there.flatMap(({ painter }) => painter.asleep?.(look, changed) ?? []);
  const asleepOn = onceForAll((changed) => latest((look: Look) => asleepAt(look, changed)));
  return {
    tenth,
    /** The pictures with which a view shows those that sleep, where these have changed their land: of the view that is painted, and of one that the camera is on its way to. */
    asleep: (look: Look, changed: Changed) => asleepOn(changed)(look), asleepAt,
    /** Has the films that a frame shows play, and gives the pictures that it takes. */
    needs(frame: WonderFrame): readonly Picture[] {
      if (still) return [];
      if (frame.pointed !== pointed) [pointed, cameAt] = [frame.pointed, frame.now];
      const [wanted, playing]: [Picture[], Wanted[]] = [[], []];
      for (const { id, painter } of there) {
        const stays = id === pointed && frame.now - cameAt >= STAYS_MS;
        const needs = painter.needs?.(frame, stays) ?? NOTHING;
        if (frame.awake[id] !== undefined) taken.set(id, needs);
        else if (taken.delete(id)) begun.delete(id);
        // The driver makes what is asked for, and that takes a moment as well.
        if (needs.prepare) device.ready(needs.prepare);
        if (stays || frame.awake[id] !== undefined) device.ready(...painter.draws);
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
      const { pictures: wanted, films: shows = [], waits = false } = taken.get(id) ?? NOTHING;
      if (!taken.has(id) || !device.ready(...painters[id]?.draws ?? [])) return 'waits';
      const paces = shows.map((each) => films.pace(each));
      // Once it has begun it goes on without what cannot be had.
      if (!begun.has(id)) {
        if (paces[0] === 'ends' || wanted.some((picture) => pictures.answered(picture) && !pictures.holds(picture))) return 'ends';
        if (waits && !wanted.every((picture) => pictures.holds(picture))) return 'waits';
      }
      if (paces.includes('waits')) return 'waits';
      if (waits) begun.add(id);
      return 'goes';
    },
    /** Whose land has changed on the tiles that show. While some are up that change it, also all that a view may show in the meantime, `before` and `after`, and how far the haze goes by the maps of the land that each leaves behind. */
    lands(frame: WonderFrame): Readonly<{ changed: Changed; up?: Readonly<{ before: Changed; after: Changed; shares: Readonly<Partial<Record<WonderId, number>>> }> }> {
      const up = there.flatMap(({ id, painter }) => { const lies = painter.lies?.(frame); return lies ? [{ id, ...lies }] : []; });
      if (up.length === 0) return { changed: frame.changed };
      const others = [...frame.changed].filter((id) => !up.some((one) => one.id === id));
      return {
        changed: changedBy([...others, ...up.filter(({ land }) => land === 'changed').map(({ id }) => id)]),
        up: { before: changedBy(others), after: changedBy([...others, ...up.map(({ id }) => id)]), shares: Object.fromEntries(up.map(({ id, share }) => [id, share])) },
      };
    },
    /** How dark it is around the deer, what the scene has to know of the land over that, and how hard the wind blows against the weather over the city. */
    dusk: (frame: WonderFrame) => deer?.dusk(frame) ?? 0,
    moves: (frame: WonderFrame) => deer?.moves(frame) ?? FLAT,
    get headwind() { return city.wind; },
    ground(draw: Draw, frame: WonderFrame) { for (const { painter } of there) painter.ground?.(draw, frame); },
    paint(draw: Draw, frame: WonderFrame, rush?: number) { for (const { painter } of there) painter.paint?.(draw, frame, rush); },
    over(draw: Draw, frame: WonderFrame) { for (const { painter } of there) painter.over?.(draw, frame); },
  };
}
