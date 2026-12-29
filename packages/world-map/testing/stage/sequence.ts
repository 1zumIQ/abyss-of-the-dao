import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { atPass, PASS } from '../../src/ui/art/caravan';
import { atSpan } from '../../src/ui/art/cranes';
import { DRAGON } from '../../src/ui/art/dragon';
import { isTarget, TARGETS, type TargetId } from '../../src/ui/art/encounters';
import { middleOf } from '../../src/ui/art/ground';
import { closestAt } from '../../src/ui/art/index';
import { changedBy, CHANGING, landAfter, landOf } from '../../src/ui/art/lands';
import { HOLLOW, MARKET } from '../../src/ui/art/market';
import { REFLECTIONS } from '../../src/ui/art/moons';
import { PEAK_ROOT } from '../../src/ui/art/peak';
import { RABBIT } from '../../src/ui/art/rabbit';
import { FINEST_LEVEL, scaleOf } from '../../src/ui/art/scroll';
import { LEFT, MIDDLE, RIGHT, THREE_SUNS } from '../../src/ui/art/suns';
import { atBridge, BRIDGE } from '../../src/ui/art/wedding';
import { shotAt, shotFor } from '../../src/ui/life/course';
import { cranesAt } from '../../src/ui/life/cranes';
import { STAR } from '../../src/ui/life/dunes';
import { LANDING } from '../../src/ui/life/ferry';
import { BANK, FLOAT } from '../../src/ui/life/fishing';
import { CLIFF } from '../../src/ui/life/footprints';
import { PASS as SAND_PASS } from '../../src/ui/life/skiff';
import { LINK_TIME } from '../../src/ui/life/link';
import { GROVE } from '../../src/ui/life/tails';
import { weddingAt } from '../../src/ui/life/wedding';
import { along, smooth } from '../../src/ui/math';
import type { Encounter } from '../../src/ui/render/encounter';
import { createEncounters } from '../../src/ui/render/encounters';
import { groundOf, type Moment, type View } from '../../src/ui/render/look';
import type { Painting } from '../../src/ui/render/painting';
import { createCamera, finestRatio } from '../../src/ui/stage/camera';
import type { Hand, Setting } from './setting';

/** What the scene clock shows on the first press. */
const PRESSED = 100;
/** When a hand without a way of its own touches which of the three suns: each of them once the pilgrim has had his time with the one before. */
const TOUCHES = [[0, LEFT], [6.6, RIGHT], [13.4, MIDDLE]] as const;
export const STEP = 1 / 60;
/** When a visit holds what can be held, and for how long. The stone falls four times, each time a little after whoever stands under it has offered a berry. */
const HOLDS: Partial<Readonly<Record<TargetId, NonNullable<Hand['holds']>>>> = { ginseng: [[0, 6.4], [13, 20.2], [27, 34], [44, 51]] };
export const holdsOf = (setting: Setting) => setting.wonder !== 'map' && isTarget(setting.wonder) ? setting.holds ?? HOLDS[setting.wonder] : undefined;
/** Where the pointer is on its way, if it has come yet. Without a way it stays where it presses. */
export function handAt(wonder: TargetId, { hand, way }: Hand, at: number): Point | null {
  if (!way) return hand ?? middleOf(TARGETS[wonder].bounds);
  return at < way[0][0] ? null : [along(way.map(([then, to]) => [then, to]), at), along(way.map(([then, , to]) => [then, to]), at)];
}

/** One scripted visit. The CLI frames individual shots. The preview can also fly into and out of them. */
export function createSequence(setting: Setting, fly = false) {
  // What a login leaves behind is a reader who is held to the rift.
  const cast = createEncounters(setting.changed ? 'held' : undefined);
  const own = CHANGING.find((id) => id === setting.wonder);
  const initial = changedBy(setting.changed ? (own ? [own] : CHANGING) : []);
  // For the lake, show the last stroke and the leap it brings.
  if (setting.wonder === 'moons') {
    for (let i = 1; i < REFLECTIONS.length - 1; i++) cast.moons.course.end(cast.moons.course.lasts(), true);
  }
  let since = -1;
  let active: TargetId | undefined;
  // The way into the rift begins wherever the reader stands.
  const camera = (fly && !setting.view) || setting.wonder === 'link' ? createCamera(() => setting.ratio, () => initial) : undefined;
  camera?.resize(setting);
  const dragAt = (t: number) => smooth((t - .28) / .42) - smooth((t - 1.06) / .38);
  /** Whether a frame is the one that comes to a moment. */
  const comesTo = (moment: number, seconds: number) => since >= moment && since - seconds < moment;
  /** Since when what a hand holds has been awake. */
  let taken: number | undefined;
  /** A hand that takes hold and lets go by the clock. What it holds sleeps again once its course is over, as on the map. */
  function hold(wonder: TargetId, holds: NonNullable<Hand['holds']>, clock: number, seconds: number) {
    const { press, loosen, course }: Encounter = cast[wonder];
    for (const [from, to] of holds) {
      if (comesTo(from, seconds)) {
        press?.({ part: 0, clock, now: clock * 1000, since: taken === undefined ? undefined : from - taken, held: true });
        taken ??= from;
      }
      if (comesTo(to, seconds) && taken !== undefined) loosen?.(true, to - taken);
    }
    if (taken === undefined || !course || since - taken < course.lasts(landOf(initial, wonder))) return;
    course.end?.(since - taken, true);
    taken = undefined;
  }
  /** How long the fish has been at the float. */
  let biting = 0;
  /** When the first of the three suns was touched, for as long as the pilgrim is about it. */
  let praising: number | undefined;
  /** Up to which second they have been touched. As long as a picture is waited for, the same moment comes with every frame. */
  let touched = -Infinity;
  /** Any number of touches belongs to one visit of the suns, so its course is played here and not by the seconds since the press. */
  function touchSuns(stage: Setting, view: View) {
    const { course, part, press } = cast.suns;
    const touches = 'way' in stage && stage.way ? [0, ...stage.again ?? []].map((at) => [at, handAt('suns', stage, at)] as const)
      : TOUCHES.map(([at, sun]) => [at, [THREE_SUNS[sun][0], THREE_SUNS[sun][1]] as Point] as const);
    touched = Math.min(touched, since);
    for (const [at, spot] of touches) {
      if (at > since || at <= touched) continue;
      touched = at;
      if (!spot) continue;
      const passed = praising === undefined ? undefined : at - praising;
      const hit = part(spot, view.scale, 0, passed);
      if (hit < 0) continue;
      press({ part: hit, since: passed });
      praising ??= at;
    }
    if (praising === undefined) return;
    course.visible(groundOf(view, stage), view.scale);
    course.update(since - praising);
    if (since - praising < course.lasts()) return;
    course.end();
    praising = undefined;
  }

  /** How it stands with a wonder just now: which lands have changed, and when it was woken. As on the map it goes on when it is pressed while it is awake, and its land has changed once it sleeps again. */
  function standing(wonder: TargetId, own: Setting) {
    let changed = initial;
    let woken = landOf(changed, wonder) === 'changed';
    let begun: number | undefined;
    const { course }: Encounter = cast[wonder];
    if (!course) return { changed, begun, shot: undefined };
    for (const at of [0, ...('again' in own && own.again ? own.again : []), Infinity]) {
      if (begun !== undefined && Math.min(at, since) >= begun + course.lasts(landOf(changed, wonder))) {
        changed = landAfter(changed, wonder);
        woken = true;
        begun = undefined;
      }
      if (at > since) break;
      begun ??= at;
    }
    return { changed, begun, shot: shotFor(course, woken) };
  }
  /** The view with which the map opens. */
  let opened: View | undefined;
  const opening = () => {
    if (opened) return opened;
    const shown = createCamera(() => setting.ratio, () => initial);
    shown.resize(setting);
    shown.open();
    opened = shown.view;
    return opened;
  };
  function viewAt(stage: Setting): View {
    if (stage.wonder === 'map') return stage.view;
    const { wonder, width, height, ratio, view } = stage;
    // Under the bare silk the login goes to the whole of the mortal world, and stays there.
    if (wonder === 'link' && since >= LINK_TIME.bare) return opening();
    if (view && (wonder !== 'link' || since < 0)) return view;
    const closest = (at: Point) => closestAt(initial, at) / finestRatio(ratio);
    if (wonder === 'footprints') return { east: CLIFF[0] + 91, north: CLIFF[1], scale: closest(CLIFF) };
    if (wonder === 'caravan') return { east: PASS[0] - 3, north: PASS[1] + 1.4, scale: Math.min(width / 62, closest(PASS)) };
    if (wonder === 'peak') return { east: -540, north: -253, scale: Math.min(width / 142, height / 82, closest(PEAK_ROOT)) };
    if (wonder === 'cranes') return { east: -29, north: -1116, scale: Math.min(width / 66, height / 40, closest([-29, -1116])) };
    if (wonder === 'fishing') return { east: BANK[0] + 6, north: BANK[1] + 1.4, scale: closest(BANK) };
    if (wonder === 'skiff') return { east: SAND_PASS[0], north: SAND_PASS[1] + 16, scale: closest(SAND_PASS) };
    if (wonder === 'ferry') return { east: LANDING[0] - 9, north: LANDING[1] - 4, scale: Math.min(width / 56, height / 36, closest(LANDING)) };
    if (wonder === 'dunes') return { east: STAR[0], north: STAR[1] + 12, scale: Math.min(width / 128, height / 66) };
    if (wonder === 'tails') return { east: GROVE[0], north: GROVE[1] + 21, scale: Math.min(width / 146, height / 88) };
    if (wonder === 'rabbit') return { east: RABBIT.feet[0], north: RABBIT.feet[1] + 9, scale: Math.min(closest(RABBIT.feet), height / 28) };
    const fit = (shown: Extent, most: number) => {
      const [west, south, east, north] = shown;
      const [x, y] = middleOf(shown);
      return { east: x, north: y, scale: Math.min(width / (east - west), height / (north - south), most) };
    };
    if (wonder === 'market') return fit(MARKET, scaleOf(FINEST_LEVEL) / finestRatio(ratio));
    if (wonder === 'wedding') return fit(BRIDGE, Infinity);
    // Its skull is touched, and all of it burns.
    if (wonder === 'dragon') return fit(DRAGON.body, Infinity);
    const { bounds } = TARGETS[wonder];
    const { begun = 0, changed, shot } = standing(wonder, stage);
    const at = since - begun;
    const centre = middleOf(bounds);
    const after = landAfter(changed, wonder);
    if (shot && at >= shot.times[0] && at < shot.times[3]) {
      const most = closestAt(after, centre, shot.paint) / finestRatio(ratio);
      if (!camera) return fit(shot.view(at, width / height).bounds, most);
      const frame = shotAt(shot, at, camera.aspect);
      camera.frame(home, frame.bounds, frame.share, most);
      return camera.view;
    }
    return fit(bounds, closestAt(after, centre, camera ? undefined : shot?.paint) / finestRatio(ratio));
  }

  /** Watch the first flinch, leave, then come back for three quick taps. */
  function reaction(stage: Setting, at: number): Pick<Moment, 'pointed' | 'pointer' | 'awake' | 'pressed' | 'changed'> {
    const { wonder } = stage;
    const nothing = { pointer: null, pressed: {}, changed: initial };
    if (wonder === 'suns') {
      const pointer = 'way' in stage && stage.way ? handAt(wonder, stage, at) : null;
      return { ...nothing, pointed: pointer && cast.suns.part(pointer, viewAt(stage).scale, 0) >= 0 ? wonder : null, pointer, awake: praising === undefined ? {} : { suns: at - praising } };
    }
    if (wonder === 'map' || !isTarget(wonder)) return { ...nothing, pointed: wonder === 'ferry' && at >= 5 && at < 6 ? wonder : null, awake: {} };
    if (holdsOf(stage)) {
      const pointer = handAt(wonder, stage, at);
      return { changed: initial, pointed: pointer && wonder, pointer, awake: taken === undefined ? {} : { [wonder]: at - taken }, pressed: pointer ? { [wonder]: pointer } : {} };
    }
    if (wonder !== 'rabbit') {
      const { changed, begun } = standing(wonder, stage);
      const pointer = stage.way || at < 0 ? handAt(wonder, stage, at) : null;
      const pressed = begun === undefined ? null : handAt(wonder, stage, begun);
      return { changed, pointed: pointer && wonder, pointer, awake: begun === undefined ? {} : { [wonder]: at - begun }, pressed: pressed ? { [wonder]: pressed } : {} };
    }
    if (at < 0) return { ...nothing, pointed: wonder, awake: {} };
    const t = at < 4.4 ? at : at - 4.4;
    const rabbit = cast.rabbit;
    rabbit.press({});
    if (at < 4.4) rabbit.course.update(1.5, true);
    else for (const tap of [.53, 1.07]) if (t >= tap) rabbit.press({ since: tap });
    return { ...nothing, pointed: at < 1.5 ? 'rabbit' : null, awake: t < rabbit.course.lasts() ? { rabbit: t } : {} };
  }

  /** Paints what there is just now. Without a way the pointer is on the wonder until that is pressed. */
  function draw(painting: Painting, time: number, seconds: number, now: number) {
    since = time;
    const { wonder, width, height, ratio } = setting;
    const ambient = !isTarget(wonder) && wonder !== 'market';
    let view = viewAt(setting);
    let pan: Moment['pan'] = [0, 0];
    let moving = false;
    if (wonder === 'footprints' && !setting.view) {
      // Let the first step wait until the stage has settled. Follow the trail over the lip, then fit both ends on a phone.
      const west = smooth((since - 7.17) / 2.35);
      const back = width < height ? smooth((since - 10.2) / 1.65) : 0;
      const x = 147 * west - 47 * back;
      const y = 13 * west + 15 * back;
      moving = since < 0 || (west > 0 && west < 1) || (back > 0 && back < 1);
      pan = [x * view.scale, -y * view.scale];
      view = { ...view, east: view.east - x, north: view.north + y };
    }
    const clock = PRESSED + (ambient ? Math.max(0, since) : since);
    const { hands } = painting;
    const tap = (spot: Point) => {
      const figure = hands.under(spot, 2 / view.scale);
      if (!figure?.tap) throw new Error(`Nothing at ${wonder} takes the tap at ${since.toFixed(2)} seconds`);
      figure.tap(clock);
    };
    const brush = (spot: Point) => { hands.brush({ at: [spot[0] * view.scale, -spot[1] * view.scale], spot, scale: view.scale, ratio, held: false, clock }); };
    if (wonder === 'peak') {
      const before = dragAt(since - seconds);
      const pull = dragAt(since);
      const distance = 21 * view.scale;
      const dx = (before - pull) * distance;
      const slope = .18;
      if (dx) hands.drag({ first: before === 0 || before === 1, by: [dx, -dx * slope], ground: groundOf(view, setting), scale: view.scale, ratio, clock });
      if (comesTo(3, seconds)) tap(PEAK_ROOT);
      pan = [-distance * pull, -distance * pull * slope];
      moving = pull !== dragAt(since - .15);
      view = { ...view, east: view.east - pan[0] / view.scale, north: view.north - pan[1] / view.scale };
    }
    // A hand approaches the market at zero and moves away a second later.
    if (wonder === 'market' && since >= 0 && since <= 1) hands.approach(HOLLOW, clock);
    if (wonder === 'caravan' && comesTo(5.1, seconds)) tap(atPass(698, 511));
    if (wonder === 'wedding' && comesTo(5, seconds)) {
      const { chair: [x, y] } = weddingAt(since);
      tap(atBridge(x, y - 30));
    }
    if (wonder === 'cranes' && comesTo(7.6, seconds)) tap(atSpan(...cranesAt(since).lead.on(12)));
    if (wonder === 'ferry' && comesTo(6, seconds)) tap([-324.55, -2170.5]);
    if (wonder === 'fishing') {
      // Strike once a bite has gone on for a while, over and over, to see what comes out.
      const float: Point = [BANK[0] + FLOAT[0], BANK[1] + FLOAT[1]];
      biting = hands.under(float, 1)?.tap ? biting + seconds : 0;
      if (since > 0 && biting > .3) tap(float);
    }
    if (wonder === 'dunes') {
      const along = since - 1;
      if (Math.abs(along) <= .24) {
        const x = along * 170;
        brush([STAR[0] + x, STAR[1] + x * .23 - 1.6 * Math.sin(x / 12)]);
      } else hands.lift();
    }
    // Approach from above as the bow crosses the notch.
    if (wonder === 'skiff' && since >= 10.5 && since < 11.5) hands.approach([SAND_PASS[0], SAND_PASS[1] + 48 - 48 * (since - 10.5)], clock);
    if (wonder === 'tails') {
      // Cross the fan, hold still, then draw the other way once it has sunk below the trees.
      const late = since > 10;
      const along = late ? (since - 11) / 2 : (since - 4.5) / 1.6;
      if (along >= 0 && along <= 1) {
        const x = late ? 38 - 85 * along : -52 + 88 * along;
        brush([GROVE[0] + x, GROVE[1] + 21 - .15 * x + 7 * Math.sin(along * 6.28)]);
      } else hands.lift();
    }
    const holds = holdsOf(setting);
    if (holds && isTarget(wonder)) hold(wonder, holds, clock, seconds);
    if (wonder === 'suns') touchSuns(setting, view);
    const response = reaction(setting, since);
    active = isTarget(wonder) && response.awake[wonder] !== undefined ? wonder : undefined;
    current = view;
    return painting.draw(view, {
      now, seconds, clock, pan, held: false,
      ...response, unnamed: false, chosen: new Set(),
      stage: { width, height }, moving, passing: false,
      signage: { signs: [], grown: -1, mini: false, small: false, told: null },
    } satisfies Moment);
  }

  const home = viewAt(setting);
  let current = home;
  return {
    cast, draw, home,
    get active() { return active; },
    get view() { return current; },
  };
}
