import type { Land } from '../art/deer';
import { WONDER_IDS, type WonderId } from '../art/wonders';
import { COURSES, shotAt, type WonderTimes } from '../life/wonders';
import type { Pace } from '../render/films';
import type { View } from '../render/look';
import type { Camera } from './camera';

/**
 * The wonders that a reader has woken: how much time has gone by for each of them, and how the camera goes with one. `left` is how the reader left the land over the deer,
 * and `onChanged` hears once that will never be again as it was.
 */
export function createWaking(camera: Camera, left: Land, onChanged: () => void) {
  let land = left;
  let awake: WonderTimes = {};
  /** The one that the camera shows, and the view from which it went there and to which it comes back. */
  let watching: Readonly<{ id: WonderId; from: View }> | undefined;

  return {
    get awake() { return awake; },
    /** How the land over the deer lies, or did when that was woken. */
    get land() { return land; },
    /** Whether the camera goes with one of them. As long as that waits for what it takes the map answers as always. */
    get watching() { return watching !== undefined && awake[watching.id] !== 0; },
    /** How hard the ground shakes. */
    get quake() { return WONDER_IDS.reduce((most, id) => Math.max(most, awake[id] === undefined ? 0 : COURSES[id].quake?.(awake[id], land) ?? 0), 0); },
    /** Wakes one. One that is awake goes on. Tells whether the camera goes with it. */
    press(id: WonderId): boolean {
      if (awake[id] !== undefined) return false;
      awake = { ...awake, [id]: 0 };
      if (!COURSES[id].shot) return false;
      if (camera.moving) camera.hold();
      watching = { id, from: camera.bound };
      return true;
    },
    /** The stage has got another size. What is under way goes on without the camera, and what has not begun sets out from the view that there is now. */
    resize() { watching = watching && awake[watching.id] === 0 ? { ...watching, from: camera.bound } : undefined; },
    /** The reader moves the camera. What has not begun by then does not begin any more. */
    letGo() {
      watching = undefined;
      if (Object.values(awake).includes(0)) awake = Object.fromEntries(Object.entries(awake).filter(([, since]) => since > 0));
    },
    /** Lets time go by for those for which it does. */
    pass(seconds: number, paceOf: (id: WonderId) => Pace) {
      const next: Partial<Record<WonderId, number>> = {};
      for (const id of WONDER_IDS) {
        const since = awake[id];
        if (since === undefined) continue;
        const { lasts, changes } = COURSES[id];
        const pace = paceOf(id);
        const then = pace === 'goes' ? since + seconds : since;
        if (changes && land === 'untouched' && since === 0 && then > 0) onChanged();
        if (pace !== 'ends' && then < lasts(land)) next[id] = then;
        else if (changes && since > 0) land = 'changed';
      }
      awake = next;
    },
    /** Takes the camera to what it shows of a wonder. Gives the location whose name and mark step aside for that. */
    frame(): string | undefined {
      if (!watching) return undefined;
      const { id, from } = watching;
      // One that sleeps again has come to its end, where the camera is back.
      const since = awake[id] ?? COURSES[id].lasts(land);
      const shot = shotAt(COURSES[id], since, land, camera.aspect);
      if (shot) camera.frame(from, shot.bounds, shot.share);
      if (awake[id] !== undefined) return shot?.behind;
      watching = undefined;
      return undefined;
    },
  };
}
