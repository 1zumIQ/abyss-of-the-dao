import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { isTarget, TARGETS, type EncounterId, type TargetId } from '../art/encounters';
import { around, middleOf } from '../art/ground';
import { closestAt } from '../art/index';
import { LINK } from '../art/link';
import { changedBy, changesLand, landAfter, landOf } from '../art/lands';
import { AT_REST, joltOf, shotAt, shotFor, type CourseTimes, type Pace, type PressSpots, type Shot } from '../life/course';
import type { Hand } from '../life/interaction';
import type { Stay } from '../life/stay';
import type { Encounter } from '../render/encounter';
import { createEncounters, entriesOf } from '../render/encounters';
import { groundOf, type View } from '../render/look';
import type { Painting } from '../render/painting';
import { FINGER_ROOM, landAt, paintedAt, sightOf, targetAt } from './bounds';
import type { Camera } from './camera';

/** So many seconds after what the camera shows has come to a stop, because something of it is still on its way, the map answers as always until it goes on. */
const ANSWERS_AFTER = 0.5;
const ASLEEP: Readonly<CourseTimes> = {};
/** CSS pixels on the shorter side of the stage from which the ground shakes as hard as it can. On a smaller one it does so by the same share of the picture, or bright and dark ground would pass over each other often enough to count as flashes (`tooling/kit/flashes.py`). */
const SHAKEN_IN_FULL = 900;

export type Hit = Readonly<{
  id: string | null;
  bySign?: boolean;
  spot?: Point;
  target?: EncounterId | null;
  taps?: boolean;
  /** Intercepts the press and tells whether the camera took up a shot. */
  press?(): boolean;
  /** Counts how long a hand rests on what can be held. */
  grasp?(): void;
}>;

/** Play optional courses on the shared camera. The encounter owns the meaning of a tap, stroke or pause. `onFind` hears of each once, as soon as it is found. */
export function createEncounterRuntime(camera: Camera, onFind: (id: EncounterId) => void, fallbackWoken: readonly TargetId[] = [], stay?: Stay) {
  const found = new Set<EncounterId>();
  /** May hear of the same encounter in every frame. */
  const discover = (id: EncounterId) => {
    if (found.has(id)) return;
    found.add(id);
    onFind(id);
  };
  const encounters = createEncounters(stay);
  const { link: login } = encounters;
  const all: Readonly<Record<EncounterId, Encounter>> = encounters;
  const entries = entriesOf(encounters);
  const courses = entries.flatMap(([id, { course }]) => course ? [{ id, course }] : []);
  const shaking = courses.filter(({ course }) => course.quake);
  const highlights = entries.filter(([, encounter]) => encounter.lit);
  const interrupted = entries.filter(([, encounter]) => encounter.interrupt);
  const covering = courses.filter(({ course }) => course.covers !== undefined);
  const woken = new Set(fallbackWoken);
  let changed = changedBy(fallbackWoken.filter(changesLand));
  let awake = ASLEEP;
  let pressed: PressSpots = {};
  /** What a hand rests on that can be held, since when, and whether it has hold of that by now. */
  let grip: (Readonly<{ id: EncounterId; spot: Point; part: number; from: number }> & { holds: boolean }) | undefined;
  let watched: (Readonly<{ id: TargetId; shot: Shot }> & ReturnType<Camera['lend']> & { stood: number }) | undefined;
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
  /** What lies over all of the map just now. */
  const cover = () => (awake === ASLEEP ? undefined : covering.find(({ id }) => awake[id] !== undefined)?.id);
  const answers = () => !watched || awake[watched.id] === 0 || watched.stood >= ANSWERS_AFTER;
  /** Tells what is held that the hand is gone. Nothing is held after that, whichever hand it was. */
  const loosen = (lifted: boolean) => {
    const held = grip?.holds ? grip.id : undefined;
    grip = undefined;
    if (held) all[held].loosen?.(lifted, awake[held]);
    return held !== undefined;
  };
  const letGo = () => {
    loosen(false);
    interrupt();
    watched = undefined;
    drop();
  };
  const play = (id: EncounterId, spot: Point, part: number, clock: number, now: number, held = false) => {
    const { press, course } = all[id];
    const since = awake[id];
    if (press?.({ part, clock, now, since, held }) === false || !course || since !== undefined) return false;
    if (course.covers !== undefined) letGo();
    const shot = isTarget(id) && shotFor(course, woken.has(id));
    if (shot) {
      drop();
      const finest = closestAt(landAfter(changed, id), middleOf(TARGETS[id].bounds), shot.paint);
      watched = { id, shot, ...camera.lend(finest), stood: 0 };
    }
    [awake, pressed] = [{ ...awake, [id]: 0 }, { ...pressed, [id]: spot }];
    return watched?.id === id;
  };

  return {
    encounters,
    discover, drop,
    /** The ground that brings the reader to where an encounter can be met. */
    sightOf: (id: EncounterId): Extent => isTarget(id) ? sightOf(id) : around(encounters[id].sight),
    get awake() { return awake; },
    get pressed() { return pressed; },
    get changed() { return changed; },
    /** A replacement renderer cannot resume a shot. Keep its result only if playback began. */
    wokenForFallback: () => [...woken],
    get watching() { return watched !== undefined; },
    get answers() { return answers(); },
    /** Whether a hand holds something, and so moves the camera no more. */
    get holding() { return grip?.holds === true; },
    get unnamed() {
      const id = watched?.id ?? cover();
      return id !== undefined && (all[id].course?.dusk?.(awake[id] ?? 0, landOf(changed, id)) ?? 0) > 0.5;
    },
    /** Whether something covers the map, which takes no input until that is over. */
    get covered() { return cover() !== undefined; },
    get stay() { return login.stay; },
    /** Touches the rift without a pointer. */
    touch(clock: number, now: number, painting: Painting) { if (login.stay === 'held' && painting.able('link')) play('link', LINK.rift, 0, clock, now); },
    /** A view as it trembles with the ground. */
    shaken(view: View): View {
      if (awake === ASLEEP) return view;
      const at: Point = [view.east, view.north];
      let [east, north] = AT_REST;
      for (const { id, course } of shaking) {
        const since = awake[id];
        if (since === undefined) continue;
        const [aside, up] = joltOf(course, since, landOf(changed, id), at);
        east += aside;
        north += up;
      }
      const unit = Math.min(1, camera.size.width / SHAKEN_IN_FULL, camera.size.height / SHAKEN_IN_FULL) / view.scale;
      return east || north ? { ...view, east: view.east + east * unit, north: view.north + north * unit } : view;
    },
    /** A painted figure intercepts a tap before the ground. An outline can instead give the tap back to a place within it. */
    under(spot: Point, finger: boolean, clock: number, now: number, far: boolean, painting?: Painting | null): Hit {
      const { scale } = camera.view;
      const figure = painting?.hands.under(spot, (finger ? FINGER_ROOM : 2) / scale);
      const place = figure ? null : paintedAt(spot, clock, scale);
      const target = figure?.id ?? targetAt(spot, scale, place, changed, finger);
      if (target && painting?.able(target)) {
        const { part, taps, holds } = all[target];
        const hit = part?.(spot, scale, finger ? FINGER_ROOM / scale : 0, awake[target]) ?? 0;
        const covered = figure && !figure.tap;
        if (hit >= 0) return {
          id: null, spot: figure ? undefined : spot, target: covered ? null : target, taps: !!figure || taps,
          press() {
            if (covered || !answers()) return false;
            if (!figure) interrupt(target);
            figure?.tap?.(clock);
            return play(target, spot, hit, clock, now);
          },
          grasp() { if (holds && !covered && answers()) grip = { id: target, spot, part: hit, from: now, holds: false }; },
        };
      }
      return { id: place ?? (far ? landAt(spot) : null), spot };
    },
    /** A hand that has rested for long enough takes hold. */
    hold(clock: number, now: number) {
      if (!grip || grip.holds || now - grip.from < (all[grip.id].holds ?? 0) * 1000) return;
      const { id, spot, part } = grip;
      grip.holds = true;
      interrupt(id);
      play(id, spot, part, clock, now, true);
    },
    loosen,
    interrupt,
    lit: (now: number) => highlights.find(([, encounter]) => encounter.lit?.(now))?.[0],
    brush(hand: Hand, now: number, painting: Painting) {
      const hit = painting.hands.brush(hand);
      if (hit && awake[hit.id] === undefined && painting.able(hit.id)) play(hit.id, hit.spot, hit.part, hand.clock, now);
    },
    letGo,
    /** Lets time go by for those for which it does. What covers the map waits until somebody attends to that. */
    pass(seconds: number, paceOf: (id: EncounterId) => Pace, pointed: string | null, attended = true) {
      if (awake === ASLEEP) return;
      let next: CourseTimes | undefined;
      for (const { id, course } of courses) {
        const since = awake[id];
        if (since === undefined) continue;
        // A map that only shrinks or is covered takes nobody away from it.
        if (course.visible && watched?.id !== id && !course.visible(groundOf(camera.view, camera.size), camera.view.scale) && attended) {
          course.end?.(since, false);
          continue;
        }
        const land = landOf(changed, id);
        const pace = attended || course.covers === undefined ? paceOf(id) : 'waits';
        const elapsed = pace === 'goes' ? since + seconds : since;
        const then = course.pauseAt ? Math.min(elapsed, course.pauseAt()) : elapsed;
        if (watched?.id === id) {
          watched.stood = pace === 'waits' ? watched.stood + seconds : 0;
          if (pace === 'ends') {
            camera.flyBack(watched.home);
            watched = undefined;
          }
        }
        if (since === 0 && then > 0 && isTarget(id)) woken.add(id);
        if (course.covers !== undefined && since < course.covers && then >= course.covers) {
          watched = undefined;
          camera.open();
        }
        course.update?.(then, pointed === id);
        if (pace !== 'ends' && then < course.lasts(land)) (next ??= {})[id] = then;
        else {
          if (pace !== 'ends' && (course.discovered?.() ?? true)) discover(id);
          course.end?.(since, pace !== 'ends');
          if (then > 0) changed = landAfter(changed, id);
        }
      }
      awake = next ?? ASLEEP;
    },
    /** Takes the camera to what it shows of a wonder. Gives the location whose name and mark step aside for that once it has begun. */
    frame(): string | undefined {
      if (!watched) return undefined;
      const { id, shot, start, home, most } = watched;
      const [, , turns, back] = shot.times;
      const since = Math.min(awake[id] ?? back, back);
      const { bounds, share, behind } = shotAt(shot, since, camera.aspect);
      camera.frame(since < turns ? start() : home(), bounds, share, most);
      if (since === back) watched = undefined;
      return watched && since > 0 ? behind : undefined;
    },
  };
}
