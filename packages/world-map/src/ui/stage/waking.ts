import type { Point } from '@daoyuan/world-map/atlas';
import { changedBy, landOf, type Changed } from '../art/lands';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { foxIn, nextFoxStop } from '../life/fox';
import { FIRST_MOON, MOON_TIME, ninth } from '../life/moons';
import { returnsAt, tease, waiting, type Teasing } from '../life/rabbit';
import { VEINS_TO_WAKE, type LitVeins } from '../life/veins';
import { COURSES, joltOf, shotAt, type WonderSpots, type WonderTimes } from '../life/wonders';
import type { Pace } from '../render/films';
import { groundOf } from '../render/look';
import type { Camera } from './camera';

/** So many seconds after what the camera shows has come to a stop, because something of it is still on its way, the map answers as always until it goes on. */
const ANSWERS_AFTER = 0.5;

/**
 * The wonders that a reader has woken: how much time has gone by for each of them, and how the camera goes with one. `left` are those whose land has changed already,
 * and `onChanged` hears of each once its land will never be again as it was.
 */
export function createWaking(camera: Camera, left: Changed, onChanged: (id: WonderId) => void) {
  let changed = left;
  let lake = FIRST_MOON;
  let veins: LitVeins | undefined;
  let foxStop = 0;
  let rabbit: Teasing | undefined;
  let awake: WonderTimes = {};
  let pressed: WonderSpots = {};
  /** The one that the camera goes with, from where it set out, where it comes back to, and for how many seconds it has stood still. */
  let watched: (Readonly<{ id: WonderId }> & ReturnType<Camera['lend']> & { stood: number }) | undefined;
  /** If the shot never began, only the last ridge needs another touch. */
  const restVeins = (since: number) => { veins = !since && veins ? new Map([...veins].slice(0, -1)) : undefined; };
  /** What has not begun does not begin any more. */
  const drop = () => {
    if (awake.veins === 0) restVeins(0);
    if (Object.values(awake).includes(0)) awake = Object.fromEntries(Object.entries(awake).filter(([, since]) => since > 0));
  };

  return {
    get awake() { return awake; },
    /** Where each of them was pressed. */
    get pressed() { return pressed; },
    get lake() { return lake; },
    get veins() { return veins; },
    get rabbit() { return awake.rabbit === undefined ? undefined : rabbit; },
    /** The wonders that have changed their land. One that is about to counts only once it sleeps again. */
    get changed() { return changed; },
    /** Whether the camera goes with one of them. */
    get watching() { return watched !== undefined; },
    /** Leave the reader alone during a shot, but let them point again between the cub's attempts or while a picture is late. */
    get answers() {
      return watched === undefined || awake[watched.id] === 0 || watched.stood >= ANSWERS_AFTER
        || (watched.id === 'fox' && awake.fox === foxStop);
    },
    /** Whether what the reader watches has made it too dark for names and marks. */
    get unnamed() { return watched !== undefined && (COURSES[watched.id].dusk?.(awake[watched.id] ?? 0, landOf(changed, watched.id)) ?? 0) > 0.5; },
    /** By how many CSS pixels the ground at a spot is shaken just now, to the east and to the north. */
    joltAt: (at: Point): Point => WONDER_IDS.reduce<Point>(([east, north], id) => {
      const [aside, up] = joltOf(COURSES[id], awake[id], landOf(changed, id), at);
      return [east + aside, north + up];
    }, [0, 0]),
    /** Wakes one at a spot. One that is awake goes on. Tells whether the camera goes with it. */
    press(id: WonderId, at: Point, clock: number, part = 0): boolean {
      if (id === 'fox') {
        // A quick second tap lets the next attempt follow the first without cutting it short.
        foxStop = nextFoxStop(awake.fox === undefined ? 0 : foxStop);
        if (awake.fox !== undefined) return watched?.id === id;
      }
      if (id === 'rabbit') rabbit = tease(rabbit, awake.rabbit);
      if (awake[id] !== undefined) return false;
      if (id === 'moons') lake = { count: lake.count, struck: part };
      if (id === 'veins') {
        // Another touch of the same ridge sends the light along it again. Only the third distinct ridge takes the camera.
        veins = new Map(veins).set(part, clock);
        if (veins.size < VEINS_TO_WAKE) return false;
      }
      if (shotAt(COURSES[id], 0, landOf(changed, id), camera.aspect)) {
        drop();
        watched = { id, ...camera.lend(), stood: 0 };
      }
      [awake, pressed] = [{ ...awake, [id]: 0 }, { ...pressed, [id]: at }];
      return watched?.id === id;
    },
    /** The reader moves the camera. */
    letGo() {
      watched = undefined;
      drop();
    },
    /** Lets time go by for those for which it does. */
    pass(seconds: number, paceOf: (id: WonderId) => Pace, pointed: string | null) {
      const next: Partial<Record<WonderId, number>> = {};
      for (const id of WONDER_IDS) {
        const since = awake[id];
        if (since === undefined) continue;
        if (id === 'fox' && watched?.id !== id && !foxIn(groundOf(camera.view, camera.size), camera.view.scale)) continue;
        const { lasts, changes } = COURSES[id];
        const land = landOf(changed, id);
        const pace = paceOf(id);
        const elapsed = pace === 'goes' ? since + seconds : since;
        const then = id === 'fox' ? Math.min(elapsed, foxStop) : elapsed;
        if (watched?.id === id) {
          watched.stood = pace === 'waits' ? watched.stood + seconds : 0;
          if (pace === 'ends') {
            camera.flyBack(watched.home);
            watched = undefined;
          }
        }
        if (changes && land === 'untouched' && since === 0 && then > 0) onChanged(id);
        let until = id === 'moons' && !ninth(lake) ? MOON_TIME.calm : lasts(land);
        if (id === 'rabbit' && rabbit) {
          if (pointed === id) rabbit = waiting(rabbit, then);
          until = returnsAt(rabbit);
        }
        if (pace !== 'ends' && then < until) next[id] = then;
        else if (id === 'veins') restVeins(since);
        else if (id === 'moons' && pace !== 'ends') lake = ninth(lake) ? FIRST_MOON : { count: lake.count + 1, struck: 0 };
        else if (changes && since > 0) changed = changedBy([...changed, id]);
      }
      awake = next;
    },
    /** Takes the camera to what it shows of a wonder. Gives the location whose name and mark step aside for that once it has begun. */
    frame(): string | undefined {
      if (!watched) return undefined;
      const { id, start, home } = watched;
      const land = landOf(changed, id);
      const lasts = COURSES[id].lasts(land);
      // One that sleeps again has come to its end, where the camera is back.
      const since = awake[id] ?? lasts;
      const shot = shotAt(COURSES[id], since, land, camera.aspect);
      if (shot) camera.frame(since < lasts / 2 ? start() : home(), shot.bounds, shot.share);
      if (awake[id] === undefined) watched = undefined;
      return watched && since > 0 ? shot?.behind : undefined;
    },
  };
}
