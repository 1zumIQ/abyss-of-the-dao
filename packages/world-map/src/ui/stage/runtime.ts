import type { Point } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';
import { changedBy, changesLand, CHANGING, landOf, type ChangeId } from '../art/lands';
import { AT_REST, joltOf, shotAt, type Course, type CourseTimes, type Pace, type PressSpots } from '../life/course';
import type { Hand } from '../life/interaction';
import type { Encounter } from '../render/encounter';
import { createEncounters, entriesOf } from '../render/encounters';
import { groundOf } from '../render/look';
import type { Painting } from '../render/painting';
import { FINGER_ROOM, landAt, paintedAt, targetAt } from './bounds';
import type { Camera } from './camera';

/** So many seconds after what the camera shows has come to a stop, because something of it is still on its way, the map answers as always until it goes on. */
const ANSWERS_AFTER = 0.5;
const ASLEEP: Readonly<CourseTimes> = {};

export type Hit = Readonly<{
  id: string | null;
  bySign?: boolean;
  spot?: Point;
  target?: EncounterId | null;
  taps?: boolean;
  /** Intercepts the press and tells whether the camera took up a shot. */
  press?(): boolean;
}>;

/** Play optional courses on the shared camera. The encounter owns the meaning of a tap, stroke or pause. */
export function createEncounterRuntime(camera: Camera, fallbackLand: readonly ChangeId[] = []) {
  const encounters = createEncounters();
  const all: Readonly<Record<EncounterId, Encounter>> = encounters;
  const entries = entriesOf(encounters);
  const courses = entries.flatMap(([id, { course }]) => course ? [{ id, course }] : []);
  const shaking = courses.filter(({ course }) => course.quake);
  const highlights = entries.filter(([, encounter]) => encounter.lit);
  const interrupted = entries.filter(([, encounter]) => encounter.interrupt);
  let changed = changedBy(fallbackLand);
  let awake = ASLEEP;
  let pressed: PressSpots = {};
  let watched: (Readonly<{ id: EncounterId; course: Course }> & ReturnType<Camera['lend']> & { stood: number }) | undefined;
  /** A reader moving on cancels only shots that never started. */
  const drop = () => {
    if (awake === ASLEEP || !Object.values(awake).includes(0)) return;
    for (const { id, course } of courses) if (awake[id] === 0) course.end?.(0, false);
    const running = Object.entries(awake).filter(([, since]) => since > 0);
    awake = running.length ? Object.fromEntries(running) : ASLEEP;
  };
  const interrupt = (except?: EncounterId) => {
    for (const [id, encounter] of interrupted) if (id !== except) encounter.interrupt?.();
  };
  const answers = () => !watched || awake[watched.id] === 0 || watched.stood >= ANSWERS_AFTER
    || (watched.course.pauseAt !== undefined && awake[watched.id] === watched.course.pauseAt());
  const play = (id: EncounterId, spot: Point, part: number, clock: number, now: number) => {
    const { press, course, taps } = all[id];
    const since = awake[id];
    if (press?.({ part, clock, now, since }) === false || !course) return false;
    if (since !== undefined) return taps === 'duringShot' && watched?.id === id;
    if (shotAt(course, 0, landOf(changed, id), camera.aspect)) {
      drop();
      watched = { id, course, ...camera.lend(), stood: 0 };
    }
    [awake, pressed] = [{ ...awake, [id]: 0 }, { ...pressed, [id]: spot }];
    return watched?.id === id;
  };

  return {
    encounters,
    get awake() { return awake; },
    get pressed() { return pressed; },
    get changed() { return changed; },
    /** A replacement renderer cannot resume a shot. Keep its result only if playback began. */
    landForFallback: () => CHANGING.filter((id) => changed.has(id) || (awake[id] ?? 0) > 0),
    get watching() { return watched !== undefined; },
    get answers() { return answers(); },
    get unnamed() { return watched !== undefined && (watched.course.dusk?.(awake[watched.id] ?? 0, landOf(changed, watched.id)) ?? 0) > 0.5; },
    joltAt(at: Point): Point {
      if (awake === ASLEEP) return AT_REST;
      let east = 0;
      let north = 0;
      for (const { id, course } of shaking) {
        const since = awake[id];
        if (since === undefined) continue;
        const [aside, up] = joltOf(course, since, landOf(changed, id), at);
        east += aside;
        north += up;
      }
      return east || north ? [east, north] : AT_REST;
    },
    /** A painted figure intercepts a tap before the ground. An outline can instead give the tap back to a place within it. */
    under(spot: Point, finger: boolean, clock: number, now: number, far: boolean, painting?: Painting | null): Hit {
      const { scale } = camera.view;
      const figure = painting?.hands.under(spot, (finger ? FINGER_ROOM : 2) / scale);
      const place = figure ? null : paintedAt(spot, clock, scale);
      const target = figure?.id ?? targetAt(spot, scale, place, changed, finger);
      if (target && painting?.able(target)) {
        const { part, taps } = all[target];
        const hit = part?.(spot, scale, finger ? FINGER_ROOM / scale : 0, awake[target]) ?? 0;
        const covered = figure && !figure.tap;
        if (hit >= 0) return {
          id: null, spot: figure ? undefined : spot, target: covered ? null : target, taps: !!figure || taps !== undefined,
          press() {
            if (covered || (!answers() && !(taps === 'duringShot' && awake[target] !== undefined))) return false;
            if (!figure) interrupt(target);
            figure?.tap?.(clock);
            return play(target, spot, hit, clock, now);
          },
        };
      }
      return { id: place ?? (far ? landAt(spot) : null), spot };
    },
    interrupt,
    lit: (now: number) => highlights.find(([, encounter]) => encounter.lit?.(now))?.[0],
    brush(hand: Hand, now: number, painting: Painting) {
      const hit = painting.hands.brush(hand);
      if (hit && awake[hit.id] === undefined && painting.able(hit.id)) play(hit.id, hit.spot, hit.part, hand.clock, now);
    },
    letGo() {
      interrupt();
      watched = undefined;
      drop();
    },
    /** Lets time go by for those for which it does. */
    pass(seconds: number, paceOf: (id: EncounterId) => Pace, pointed: string | null) {
      if (awake === ASLEEP) return;
      let next: CourseTimes | undefined;
      for (const { id, course } of courses) {
        const since = awake[id];
        if (since === undefined) continue;
        if (course.visible && watched?.id !== id && !course.visible(groundOf(camera.view, camera.size), camera.view.scale)) {
          course.end?.(since, false);
          continue;
        }
        const land = landOf(changed, id);
        const pace = paceOf(id);
        const elapsed = pace === 'goes' ? since + seconds : since;
        const then = course.pauseAt ? Math.min(elapsed, course.pauseAt()) : elapsed;
        if (watched?.id === id) {
          watched.stood = pace === 'waits' ? watched.stood + seconds : 0;
          if (pace === 'ends') {
            camera.flyBack(watched.home);
            watched = undefined;
          }
        }
        course.update?.(then, pointed === id);
        if (pace !== 'ends' && then < course.lasts(land)) (next ??= {})[id] = then;
        else {
          course.end?.(since, pace !== 'ends');
          if (then > 0 && land === 'untouched' && changesLand(id)) changed = changedBy([...changed, id]);
        }
      }
      awake = next ?? ASLEEP;
    },
    /** Takes the camera to what it shows of a wonder. Gives the location whose name and mark step aside for that once it has begun. */
    frame(): string | undefined {
      if (!watched) return undefined;
      const { id, start, home, course } = watched;
      const land = landOf(changed, id);
      const lasts = course.lasts(land);
      // One that sleeps again has come to its end, where the camera is back.
      const since = awake[id] ?? lasts;
      const shot = shotAt(course, since, land, camera.aspect);
      if (shot) camera.frame(since < lasts / 2 ? start() : home(), shot.bounds, shot.share);
      if (awake[id] === undefined) watched = undefined;
      return watched && since > 0 ? shot?.behind : undefined;
    },
  };
}
