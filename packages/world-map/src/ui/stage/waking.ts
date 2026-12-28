import type { Point } from '@daoyuan/world-map/atlas';
import { changedBy, landOf, type Changed } from '../art/lands';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { COURSES, joltOf, shotAt, type WonderSpots, type WonderTimes } from '../life/wonders';
import type { Pace } from '../render/films';
import type { Camera } from './camera';

/** So many seconds after what the camera shows has come to a stop, because something of it is still on its way, the map answers as always until it goes on. */
const ANSWERS_AFTER = 0.5;

/**
 * The wonders that a reader has woken: how much time has gone by for each of them, and how the camera goes with one. `left` are those whose land has changed already,
 * and `onChanged` hears of each once its land will never be again as it was.
 */
export function createWaking(camera: Camera, left: Changed, onChanged: (id: WonderId) => void) {
  let changed = left;
  let awake: WonderTimes = {};
  let pressed: WonderSpots = {};
  /** The one that the camera goes with, from where it set out, where it comes back to, and for how many seconds it has stood still. */
  let watched: (Readonly<{ id: WonderId }> & ReturnType<Camera['lend']> & { stood: number }) | undefined;
  /** What has not begun does not begin any more. */
  const drop = () => { if (Object.values(awake).includes(0)) awake = Object.fromEntries(Object.entries(awake).filter(([, since]) => since > 0)); };

  return {
    get awake() { return awake; },
    /** Where each of them was pressed. */
    get pressed() { return pressed; },
    /** The wonders that have changed their land. One that is about to counts only once it sleeps again. */
    get changed() { return changed; },
    /** Whether the camera goes with one of them. */
    get watching() { return watched !== undefined; },
    /** Whether the map answers as always: a reader who watches is left alone, but not while what they watch waits to begin, or for long. */
    get answers() { return watched === undefined || awake[watched.id] === 0 || watched.stood >= ANSWERS_AFTER; },
    /** Whether what the reader watches has made it too dark for names and marks. */
    get unnamed() { return watched !== undefined && (COURSES[watched.id].dusk?.(awake[watched.id] ?? 0, landOf(changed, watched.id)) ?? 0) > 0.5; },
    /** By how many CSS pixels the ground at a spot is shaken just now, to the east and to the north. */
    joltAt: (at: Point): Point => WONDER_IDS.reduce<Point>(([east, north], id) => {
      const [aside, up] = joltOf(COURSES[id], awake[id], landOf(changed, id), at);
      return [east + aside, north + up];
    }, [0, 0]),
    /** Wakes one at a spot. One that is awake goes on. Tells whether the camera goes with it. */
    press(id: WonderId, at: Point): boolean {
      if (awake[id] !== undefined) return false;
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
    pass(seconds: number, paceOf: (id: WonderId) => Pace) {
      const next: Partial<Record<WonderId, number>> = {};
      for (const id of WONDER_IDS) {
        const since = awake[id];
        if (since === undefined) continue;
        const { lasts, changes } = COURSES[id];
        const land = landOf(changed, id);
        const pace = paceOf(id);
        const then = pace === 'goes' ? since + seconds : since;
        if (watched?.id === id) {
          watched.stood = pace === 'waits' ? watched.stood + seconds : 0;
          if (pace === 'ends') {
            camera.flyBack(watched.home);
            watched = undefined;
          }
        }
        if (changes && land === 'untouched' && since === 0 && then > 0) onChanged(id);
        if (pace !== 'ends' && then < lasts(land)) next[id] = then;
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
