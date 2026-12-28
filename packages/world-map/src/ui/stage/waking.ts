import type { Point } from '@daoyuan/world-map/atlas';
import type { Land } from '../art/deer';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { foxIn, nextFoxStop } from '../life/fox';
import { FIRST_MOON, MOON_TIME, ninth } from '../life/moons';
import { returnsAt, tease, waiting, type Teasing } from '../life/rabbit';
import { COURSES, joltOf, shotAt, type WonderTimes } from '../life/wonders';
import type { Pace } from '../render/films';
import { groundOf } from '../render/look';
import type { Camera } from './camera';

/** So many seconds after what the camera shows has come to a stop, because something of it is still on its way, the map answers as always until it goes on. */
const ANSWERS_AFTER = 0.5;

/**
 * The wonders that a reader has woken: how much time has gone by for each of them, and how the camera goes with one. `left` is how the reader left the land over the deer,
 * and `onChanged` hears once that will never be again as it was.
 */
export function createWaking(camera: Camera, left: Land, onChanged: () => void) {
  let land = left;
  let lake = FIRST_MOON;
  let foxStop = 0;
  let rabbit: Teasing | undefined;
  let awake: WonderTimes = {};
  let webOrigin: Point | undefined;
  /** The one that the camera goes with, from where it set out, where it comes back to, and for how many seconds it has stood still. */
  let watched: (Readonly<{ id: WonderId }> & ReturnType<Camera['lend']> & { stood: number }) | undefined;
  /** What has not begun does not begin any more. */
  const drop = () => { if (Object.values(awake).includes(0)) awake = Object.fromEntries(Object.entries(awake).filter(([, since]) => since > 0)); };

  return {
    get awake() { return awake; },
    get webOrigin() { return webOrigin; },
    get lake() { return lake; },
    get rabbit() { return awake.rabbit === undefined ? undefined : rabbit; },
    /** How the land over the deer lies, or did when that was woken. */
    get land() { return land; },
    /** Whether the camera goes with one of them. */
    get watching() { return watched !== undefined; },
    /** Leave the reader alone during a shot, but let them point again between the cub's attempts or while a picture is late. */
    get answers() {
      return watched === undefined || awake[watched.id] === 0 || watched.stood >= ANSWERS_AFTER
        || (watched.id === 'fox' && awake.fox === foxStop);
    },
    /** Whether what the reader watches has made it too dark for names and marks. */
    get unnamed() { return watched !== undefined && (COURSES[watched.id].dusk?.(awake[watched.id] ?? 0, land) ?? 0) > 0.5; },
    /** By how many CSS pixels the ground at a spot is shaken just now, to the east and to the north. */
    joltAt: (at: Point): Point => WONDER_IDS.reduce<Point>(([east, north], id) => {
      const [aside, up] = joltOf(COURSES[id], awake[id], land, at);
      return [east + aside, north + up];
    }, [0, 0]),
    /** Wakes one. One that is awake goes on. Tells whether the camera goes with it. */
    press(id: WonderId, spot: Point, moon = 0): boolean {
      if (id === 'fox') {
        // A quick second tap lets the next attempt follow the first without cutting it short.
        foxStop = nextFoxStop(awake.fox === undefined ? 0 : foxStop);
        if (awake.fox !== undefined) return watched?.id === id;
      }
      if (id === 'rabbit') rabbit = tease(rabbit, awake.rabbit);
      if (awake[id] !== undefined) return false;
      if (id === 'moons') lake = { count: lake.count, struck: moon };
      if (id === 'web') webOrigin = spot;
      if (COURSES[id].shot) {
        drop();
        watched = { id, ...camera.lend(), stood: 0 };
      }
      awake = { ...awake, [id]: 0 };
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
        if (changes && land === 'untouched' && since === 0 && then > 0) onChanged();
        let until = id === 'moons' && !ninth(lake) ? MOON_TIME.calm : lasts(land);
        if (id === 'rabbit' && rabbit) {
          if (pointed === id) rabbit = waiting(rabbit, then);
          until = returnsAt(rabbit);
        }
        if (pace !== 'ends' && then < until) next[id] = then;
        else if (id === 'moons' && pace !== 'ends') lake = ninth(lake) ? FIRST_MOON : { count: lake.count + 1, struck: 0 };
        else if (changes && since > 0) land = 'changed';
      }
      awake = next;
    },
    /** Takes the camera to what it shows of a wonder. Gives the location whose name and mark step aside for that once it has begun. */
    frame(): string | undefined {
      if (!watched) return undefined;
      const { id, start, home } = watched;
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
