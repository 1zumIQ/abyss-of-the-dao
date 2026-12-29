import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { atPass, PASS } from '../../src/ui/art/caravan';
import { atSpan } from '../../src/ui/art/cranes';
import { DRAGON } from '../../src/ui/art/dragon';
import { isTarget, TARGETS, type Target, type TargetId } from '../../src/ui/art/encounters';
import { middleOf, type Outline } from '../../src/ui/art/ground';
import { closestAt } from '../../src/ui/art/index';
import { CHANGING, landAfter, type Changed } from '../../src/ui/art/lands';
import { GINSENG } from '../../src/ui/art/ginseng';
import { HOLLOW, MARKET } from '../../src/ui/art/market';
import { REFLECTIONS } from '../../src/ui/art/moons';
import { PEAK_ROOT } from '../../src/ui/art/peak';
import { RABBIT } from '../../src/ui/art/rabbit';
import { FINEST_LEVEL, scaleOf } from '../../src/ui/art/scroll';
import { LEFT, MIDDLE, RIGHT, THREE_SUNS } from '../../src/ui/art/suns';
import { VEIN_RIDGES } from '../../src/ui/art/veins';
import { atBridge, BRIDGE } from '../../src/ui/art/wedding';
import { cranesAt } from '../../src/ui/life/cranes';
import { STAR } from '../../src/ui/life/dunes';
import { LANDING } from '../../src/ui/life/ferry';
import { BANK, FLOAT } from '../../src/ui/life/fishing';
import { CLIFF } from '../../src/ui/life/footprints';
import { PASS as SAND_PASS } from '../../src/ui/life/skiff';
import { GROVE } from '../../src/ui/life/tails';
import { weddingAt } from '../../src/ui/life/wedding';
import { along, smooth } from '../../src/ui/math';
import type { Encounter } from '../../src/ui/render/encounter';
import { groundOf, type Moment, type View } from '../../src/ui/render/look';
import type { Painting } from '../../src/ui/render/painting';
import { createCamera, finestRatio, WORLD } from '../../src/ui/stage/camera';
import { createEncounterRuntime } from '../../src/ui/stage/runtime';
import type { Hand, Setting } from './setting';

/** What the scene clock shows on the first press. */
const PRESSED = 100;
const [FIRST_RIDGE, SECOND_RIDGE, LAST_RIDGE] = VEIN_RIDGES.map(({ x, y, dx, dy }): Point => [x + dx / 2, y + dy / 2]);
const spotOf = ([east, north]: readonly [...Point, ...unknown[]]): Point => [east, north];
/** Where a hand rests and presses that is told nothing else, if not in the middle of the wonder. */
const SPOTS: Readonly<Partial<Record<TargetId, Point>>> = { veins: LAST_RIDGE, moons: REFLECTIONS[0].at, ginseng: spotOf(GINSENG.stone) };
/**
 * When such a hand presses, and on which other spots, where a single press is not all. Each of the three suns is touched once the pilgrim has had his time with the one before. The rabbit is left alone after its first
 * flinch, and then tapped three times.
 */
const PRESSES: Readonly<Partial<Record<TargetId, readonly (readonly [at: number, spot?: Point])[]>>> = {
  veins: [[-.8, FIRST_RIDGE], [-.4, SECOND_RIDGE], [0]], rabbit: [[0], [4.4], [4.93], [5.47]],
  suns: [[0, spotOf(THREE_SUNS[LEFT])], [6.6, spotOf(THREE_SUNS[RIGHT])], [13.4, spotOf(THREE_SUNS[MIDDLE])]],
};
export const STEP = 1 / 60;
/** When a visit holds what can be held, and for how long. The stone falls four times, each time a little after whoever stands under it has offered a berry. */
const HOLDS: Partial<Readonly<Record<TargetId, NonNullable<Hand['holds']>>>> = { ginseng: [[0, 6.4], [13, 20.2], [27, 34], [44, 51]] };
export const holdsOf = (setting: Setting) => setting.wonder !== 'map' && isTarget(setting.wonder) ? setting.holds ?? HOLDS[setting.wonder] : undefined;
/** What of a wonder answers on the land that a stage begins with. */
function outlineOn(wonder: TargetId, { changed }: Pick<Setting, 'changed'>): Outline {
  const target: Target = TARGETS[wonder];
  return changed ? target.changed ?? target : target;
}
/** Where the pointer is on its way, if it has come yet. Without a way it stays where it presses. */
export function handAt(wonder: TargetId, { hand, way, changed }: Hand & Pick<Setting, 'changed'>, at: number): Point | null {
  if (!way) return hand ?? SPOTS[wonder] ?? middleOf(outlineOn(wonder, { changed }).bounds);
  return at < way[0][0] ? null : [along(way.map(([then, to]) => [then, to]), at), along(way.map(([then, , to]) => [then, to]), at)];
}

/** How close a reader can come to a spot, or the camera to a painting of its own that has so many pixels to an 亿里. */
export const closestTo = (land: Changed, at: Point, ratio: number, paint?: number) => closestAt(land, at, paint) / finestRatio(ratio);

/** One scripted visit, on which [the map's own runtime](../../src/ui/stage/runtime.ts) plays what a hand does. The CLI frames individual shots. The preview can also fly into and out of them. */
export function createSequence(setting: Setting, fly = false) {
  const { wonder, width, height, ratio } = setting;
  const own = CHANGING.find((id) => id === wonder);
  // The way into the rift begins wherever the reader stands.
  const flies = (fly && !setting.view) || wonder === 'link';
  const camera = createCamera(() => ratio, () => runtime.changed);
  camera.resize(setting);
  // What a login leaves behind is a reader who is held to the rift.
  const runtime = createEncounterRuntime(camera, setting.changed ? (own ? [own] : CHANGING) : [], setting.changed ? 'held' : undefined);
  const { encounters: cast } = runtime;
  /** The wonder that is played, if it is one, with what it does and what the hand does to it. */
  const played = wonder !== 'map' && isTarget(wonder) ? { id: wonder, encounter: cast[wonder] as Encounter, stage: setting as Hand & Setting } : undefined;
  // For the lake, show the last stroke and the leap it brings.
  if (wonder === 'moons') {
    for (let i = 1; i < REFLECTIONS.length - 1; i++) cast.moons.course.end(cast.moons.course.lasts(), true);
  }
  let since = -1;
  const dragAt = (t: number) => smooth((t - .28) / .42) - smooth((t - 1.06) / .38);
  /** Whether a frame is the one that comes to a moment. */
  const comesTo = (moment: number, seconds: number) => since >= moment && since - seconds < moment;
  /** How long the fish has been at the float. */
  let biting = 0;
  /** What the pointer rests on. */
  let pointed: Moment['pointed'] = null;

  /** Puts the camera where the picture is taken. */
  const standAt = (view: View) => {
    camera.frame(view, WORLD, 0, 1);
    camera.hold();
  };
  /** What lies under a hand at a spot. A picture can be taken from farther away than a hand would find anything. */
  function under(painting: Painting, { id, stage }: NonNullable<typeof played>, spot: Point, clock: number, now: number) {
    const { bounds: [west, , east] } = outlineOn(id, stage);
    if (!flies) standAt({ ...current, scale: Math.max(current.scale, width / (east - west)) });
    // Nor does it wait for the flash of lightning after which the tenth storey can be touched.
    const hit = runtime.under(spot, false, clock, now, false, { ...painting, able: () => true });
    if (!flies) standAt(current);
    return hit;
  }
  function press(painting: Painting, on: NonNullable<typeof played>, spot: Point, clock: number, now: number) {
    // The monk only looks up at three quick knocks.
    for (let left = on.id === 'monk' ? 3 : 1; left > 0; left -= 1) {
      const hit = under(painting, on, spot, clock, now);
      if (hit.target !== on.id && runtime.awake[on.id] === undefined) throw new Error(`Nothing of ${on.id} takes a press at ${spot.join()}`);
      hit.press?.();
    }
  }
  /** What the hand does, by the second. */
  const acts: (readonly [at: number, act: (painting: Painting, clock: number, now: number) => void])[] = [];
  if (played) {
    const { id, stage, encounter: { holds: rests = 0 } } = played;
    const { hand, way, again = [] } = stage;
    const holds = holdsOf(setting);
    // It has rested for long enough by the time at which it takes hold.
    for (const [from, to] of holds ?? []) acts.push(
      [from - rests - .01, (painting, clock, now) => { const spot = handAt(id, stage, from); if (spot) under(painting, played, spot, clock, now).grasp?.(); }],
      [from, (_, clock, now) => { runtime.hold(clock, now); }], [to, () => { runtime.loosen(true); }],
    );
    const presses = holds ? [] : (!hand && !way && !again.length && PRESSES[id]) || [0, ...again].map((at) => [at] as const);
    for (const [at, spot = handAt(id, stage, at)] of presses) if (spot) acts.push([at, (painting, clock, now) => { press(painting, played, spot, clock, now); }]);
  }
  /** Up to which second all of that was done. As long as a picture is waited for, the same moment comes with every frame. */
  let done = -Infinity;
  /** Lets time go by until a moment, with all that the hand does on the way. What is not there yet holds up the stage, and so all of this. */
  function goTo(painting: Painting, until: number, now: number) {
    const pass = (to: number) => {
      const seconds = to - done;
      done = to;
      if (!played) return;
      const { id, encounter: { course }, stage } = played;
      const passed = runtime.awake[id];
      const spot = handAt(id, stage, to);
      // Who waits to be tapped goes on without a stop.
      if (spot && passed !== undefined && passed + seconds > (course?.pauseAt?.() ?? Infinity)) press(painting, played, spot, PRESSED + to, now);
      runtime.pass(seconds, () => 'goes', pointed);
    };
    for (const [at, act] of acts) {
      if (at <= done || at > until) continue;
      pass(at);
      act(painting, PRESSED + at, now - (until - at) * 1000);
    }
    if (until > done) pass(until);
  }

  /** Where the picture is taken by default. */
  function viewAt(stage: Setting): View {
    if (stage.wonder === 'map') return stage.view;
    const { wonder, view } = stage;
    if (view) return view;
    const closest = (at: Point) => closestTo(runtime.changed, at, ratio);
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
    const { shot } = (cast[wonder] as Encounter).course ?? {};
    const { [wonder]: at = -1 } = runtime.awake;
    const { bounds } = TARGETS[wonder];
    const most = closestTo(landAfter(runtime.changed, wonder), middleOf(bounds), ratio, flies ? undefined : shot?.paint);
    return shot && runtime.watching && at >= shot.times[0] && at < shot.times[3] ? fit(shot.view(at, width / height).bounds, most) : fit(bounds, most);
  }

  /** Paints what there is just now. Without a way the pointer is on the wonder until that is pressed. */
  function draw(painting: Painting, time: number, seconds: number, now: number) {
    since = time;
    goTo(painting, since, now);
    // At the end of a shot the camera is the reader's again.
    runtime.frame();
    const ambient = !isTarget(wonder) && wonder !== 'market';
    let view = flies ? camera.view : viewAt(setting);
    if (!flies) standAt(view);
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
    current = view;
    const { awake, pressed, changed, unnamed } = runtime;
    let pointer: Point | null = null;
    pointed = wonder === 'ferry' && since >= 5 && since < 6 ? wonder : null;
    if (played) {
      const { id, stage } = played;
      // Without a way it leaves with the press, unless it holds something. The rabbit does not dare come out as long as it is there.
      if (stage.way || holdsOf(setting) || (since < (id === 'rabbit' ? 1.5 : 0) && id !== 'suns')) pointer = handAt(id, stage, since);
      pointed = pointer ? under(painting, played, pointer, clock, now).target ?? null : runtime.lit(now) ?? null;
    }
    const trembling = runtime.shaken(view);
    return painting.draw(trembling, {
      now, seconds, clock, pan, held: false, pointed, pointer, awake, pressed, changed, unnamed, chosen: new Set(),
      stage: { width, height }, moving: moving || trembling.east !== view.east || trembling.north !== view.north, passing: false,
      signage: { signs: [], grown: -1, mini: false, small: false, told: null },
    } satisfies Moment);
  }

  const home = viewAt(setting);
  let current = home;
  standAt(home);
  return {
    cast, draw, home,
    /** The wonder that is awake. */
    get active() { return played && runtime.awake[played.id] !== undefined ? played.id : undefined; },
    get view() { return current; },
  };
}
