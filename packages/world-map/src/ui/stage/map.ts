import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER, type Extent, type Point } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';
import { around, overlap } from '../art/ground';
import { isRiftNear, LINK } from '../art/link';
import { PAINTED, wandererAt } from '../art/sites';
import type { Snapshot } from '../details/contract';
import { mix } from '../math';
import type { Device, Shares } from '../render/device';
import { openGraphics } from '../render/graphics';
import { groundOf, type Moment, type View } from '../render/look';
import { createPainting, type Painting } from '../render/painting';
import { boundsOf, regionOf } from './bounds';
import { createCamera, HEAVEN, REALM_BORDER, sameSize, WORLD, type Mount } from './camera';
import type { Beginning, Choice, Layout, Lettering, Orders, Reports } from './contract';
import type { Size } from './labels';
import { createNames } from './names';
import { sharedNow, type Resize } from './overlays';
import { createEncounterRuntime, type Hit } from './runtime';
import { pixelsOf } from './screen';

/** A map on which nothing moves by itself only looks for new tiles so often. */
const STILL_MS = 200;
/** How often what the mouse rests on is looked up again while the camera or, unless the map is still, 天机阁 moves. */
const AIMS_EVERY_MS = 110;
/** How often the page hears where the view is while it moves, and where 天机阁 is while it rests. */
const [SIGHTS_EVERY_MS, SPOTS_EVERY_MS] = [32, 1000];
/** So many milliseconds after the last movement every name has found its best side. */
const CALM_AFTER = 400;
/** Half the width of the view that follows 天机阁, in 亿里. */
const FOLLOWING = 330;
/** A device that takes longer than so many seconds for a frame, so many frames in a row, works the painting out with fewer pixels, down to so many to a CSS pixel. Marks and names keep all of theirs. */
const [SLOW_FRAME, SLOW_FRAMES] = [0.045, 45];
const [LEAST_RATIO, RATIO_STEP] = [0.75, 0.35];
/**
 * One that cannot keep up with its screen while the map moves does so only then, with this share of the pixels along each side: nobody sees that in motion.
 * A frame is late when it takes so many times as long as one does while the map rests. Each counts for one and is made up for by so many in time, until there are so many.
 */
const SWIFT = { share: 0.7, late: 1.5, madeUpBy: 10, most: 8 };
/** So many milliseconds after its last step the map counts as moving still. */
const LINGERS = 150;
/** Graphics that the driver took away come back within a moment or not at all. Nobody is held to a rift that has not been drawn for so many seconds, nor to one that they cannot enter. */
const GONE_AFTER = 5;
/** CSS pixels the tools take at the right of the minimap and of a full screen, beside an inscription and without one. */
const TOOLS = { mini: 48, full: 68, told: 84 };
/** The most an inscription takes of the left of a full screen, in CSS pixels and as a share of its width. */
const [TOLD, TOLD_SHARE] = [650, 0.45];
/** An inscription that reaches beyond this share of the stage lies along its bottom instead, and leaves at least some of its height. */
const [BESIDE, TOLD_HEIGHT] = [0.65, 0.65];
/** A stage up to this wide, in CSS pixels, has no room to spare beside its tools. */
const NARROW = 720;
/** The closest a minimap comes, in CSS pixels per 亿里: a place shows whole there, among its neighbours. It is to find the way by; a place itself is for the full screen. */
const MINIMAP_CLOSEST = 0.4;

/** How a stage holds the picture between its tools and its inscription. */
function mountOf({ overlays: { mini, tale }, size: { width, height } }: Layout): Mount {
  if (mini) return { left: 0, right: TOOLS.mini, bottom: 0, closest: MINIMAP_CLOSEST };
  if (!tale) return { left: 0, right: width > NARROW ? TOOLS.full : 0, bottom: 0 };
  if (tale.x + tale.width / 2 > width * BESIDE) return { left: 0, right: 0, bottom: Math.min(height - tale.y + tale.height / 2, height * TOLD_HEIGHT) };
  return { left: Math.min(TOLD, width * TOLD_SHARE), right: TOOLS.told, bottom: 0 };
}

/** How far a stage has come on its way to another size. */
function shareOf({ begun, milliseconds, shares }: Resize): number {
  const step = (Math.max(0, sharedNow() - begun) / milliseconds) * (shares.length - 1);
  const [before, after] = [shares[Math.floor(step)] ?? 1, shares[Math.floor(step) + 1] ?? 1];
  return step >= shares.length - 1 ? 1 : mix(before, after, step % 1);
}

/**
 * The map itself: one loop moves the camera, finds the names their places and paints all of it. It knows no page, but hears from one what
 * the reader does and tells it what comes of that. Without graphics it goes on telling where everything lies, so that the page can show the names by itself.
 */
export function runMap({ canvas, still: asked, fallbackWoken, stay }: Beginning, page: Reports, life: Lifetime, graphics = openGraphics): Orders & Pick<Moment, 'awake' | 'changed'> & { readonly view: View } {
  /** Whether nothing moves by itself: the reader asked for it, or there is no graphics card to paint that with. */
  let still = asked;
  /** Pixels of the canvas to a CSS pixel. */
  let ratio = 1;
  const camera = createCamera(() => ratio, () => runtime.changed);
  const names = createNames(camera);
  const runtime = createEncounterRuntime(camera, (id) => { page.onFind(id); }, fallbackWoken, stay);
  /** Nothing while the graphics are being opened, and null where there are none. */
  let painting: Painting | null | undefined;
  /** What it is painted on, and for how many seconds of frames that has been lost. */
  let [device, lostFor]: [Device | undefined, number] = [undefined, 0];
  let lettering: Lettering | undefined;

  let clock = Math.random() * 9000;
  let following = false;
  /** The stay that the page last heard of. */
  let toldStay = runtime.stay;
  const tellStay = () => { if (toldStay !== runtime.stay) page.onStay(toldStay = runtime.stay); };
  /** Whether the page last heard that a scene has the camera or covers the map. */
  let toldShowing = false;
  /** The rift is out of reach, so nobody can be held to it. */
  const strand = () => {
    runtime.encounters.link.strand();
    tellStay();
  };
  /** An order of the reader, which nobody hears while something covers the map. */
  const heard = <Given extends readonly unknown[]>(order: (...given: Given) => void) => (...given: Given) => { if (!runtime.covered) order(...given); };
  /** Whether the finger that is down has held something or been on what covers the map. Whatever else it does counts for nothing then, up to the click as it lifts off. */
  let spent = false;
  const letGo = (dragging = false) => {
    following = false;
    painting?.abandon();
    if (!dragging) painting?.hands.lift();
    spent ||= runtime.holding;
    runtime.letGo();
  };
  const zoom: Orders['zoom'] = (factor, about, eased = true) => {
    if (runtime.holding) return;
    letGo();
    camera.zoom(factor, about?.[0], about?.[1], eased && !still);
  };
  let layout: Layout | undefined;
  /** Whether the reader has the map before them. A minimap is only to find the way by, and the star chart or details cover the map. No encounter answers a hand or begins there. A course that has begun before still comes to its end and counts. */
  const isAttended = () => layout !== undefined && !layout.overlays.mini && !layout.overlays.chart;
  /** The painting for a hand that wakes what lies in it. */
  const inReach = () => (isAttended() ? painting : null);
  let pan: Point = [0, 0];
  let [movedAt, last, slow, frame] = [-Infinity, 0, 0, 0];
  let shares: Shares = { resting: 1, moving: 1 };
  /** The seconds between two frames while the map rests, which are the screen's own, and how far it has fallen behind that. */
  let [beat, behind] = [1 / 60, 0];
  let ready = false;
  let drawn: View | null = null;
  /** The view that the page last heard of, or the end of its flight, when, and whether the chosen place's land was out of sight there. */
  let [toldOf, toldAt, away]: [View | null, number, boolean] = [null, 0, false];
  /** Whether the page has heard where everything lies since something moved, and when. */
  let [settled, settledAt] = [false, 0];
  /** Undefined before entry, null after a drag, or the pointer that the map is following. */
  let pointer: Point | null | undefined;
  let touching = false;
  const startle = (spot: Point) => inReach()?.hands.approach(spot, clock) ?? false;
  let [aimedIn, aimedAt]: [View | null, number] = [null, 0];
  let pointed: string | null = null;
  let open = false;
  let { people, chosen }: Choice = { people: new Map(), chosen: new Set() };

  /** The size the canvas was given, in CSS pixels; null while it needs one. */
  let sheet: Size | null = null;
  /** Whether the canvas may stay as it is for the next frame. A new size empties it, and everything it is painted from is made anew: so a stage that grows gets its last size at once, and one that shrinks only when it has arrived. */
  const fits = (given: Size, room: Size) => (camera.growing ? given.width >= room.width && given.height >= room.height : sameSize(given, room));
  /** What the whole canvas shows, whose south-east corner is the stage's. */
  const viewOnSheet = ({ width, height }: Size): View => {
    const { view, size } = camera;
    if (!camera.growing) return view;
    return { ...view, east: view.east - (width - size.width) / 2 / view.scale, north: view.north + (height - size.height) / 2 / view.scale };
  };
  const prepare = () => { painting?.prepare(camera.bound, pixelsOf(camera.boundSize, ratio)); };
  const isOpen = (id: string | null) => id !== null && people.has(id) && !chosen.has(id);

  const point = (id: string | null, bySign = false, target: EncounterId | null = null) => {
    // A still map is seldom painted anew, but it answers at once.
    if (names.point(id)) [settled, drawn] = [false, still ? null : drawn];
    const chooses = isOpen(id);
    const answers = chooses || (bySign && id !== null && chosen.has(id)) || target !== null;
    if (answers !== open) {
      open = answers;
      page.onOpen(open);
    }
    // A land has no picture of its own, so only its name answers.
    pointed = chooses && id !== null && PAINTED.includes(id) ? id : target;
  };
  /** Names come first. An encounter may cover a place or let the tap through to the ground. */
  const under = (at: Point, finger = false): Hit => {
    const sign = runtime.unnamed ? null : names.under(at, finger);
    if (sign !== null) return { id: sign, bySign: true };
    return runtime.under(camera.groundAt(...at), finger, clock, last, names.far, inReach());
  };
  const aim = (now: number) => {
    const { view } = camera;
    if (!runtime.answers || !pointer || (aimedIn !== null && ((view === aimedIn && still) || camera.flying || now - aimedAt < AIMS_EVERY_MS))) return;
    [aimedIn, aimedAt] = [view, now];
    if (touching) {
      startle(camera.groundAt(...pointer));
      return;
    }
    const { id, bySign, spot, target } = under(pointer);
    if (spot) startle(spot);
    point(id, bySign, target);
  };

  graphics(canvas, life, (given, session) => {
    device = given;
    if (device?.software) still = true;
    // A map without graphics hands on how the reader stands to the one that takes over. On a still one there is no rift.
    if (still) strand();
    if (device) page.onStill(still);
    else page.onBare(runtime.wokenForFallback());
    painting = device ? createPainting(device, session, still, runtime.encounters, runtime.discover) : null;
    if (lettering) painting?.letter(lettering);
    sheet = null;
  });

  /** Where the rift stands on the stage, and whether it is near enough to be touched. */
  const riftNow = () => {
    const [x, y] = camera.at(LINK.rift);
    const { size: { width, height }, view: { scale } } = camera;
    return { x, y, offset: 0, named: true, present: !still && isAttended() && isRiftNear(scale) && x > 0 && y > 0 && x < width && y < height };
  };

  /** Tells the page what it shows of the view, and where its buttons belong. They are for the keyboard and for readers who hear the page, so they come to their places once the map rests; without graphics they are all there is to see. */
  const report = (now: number) => {
    const { view, bound, boundSize } = camera;
    if ((view !== toldOf || camera.flying) && now - toldAt >= SIGHTS_EVERY_MS) {
      const ground = groundOf(bound, boundSize);
      const [first] = chosen;
      const region = first === undefined ? null : regionOf(first);
      // While nothing of the chosen place's land is in sight, the inscription steps aside.
      away = region !== null && !overlap(region, ground);
      [toldOf, toldAt] = [view, now];
      page.onSight({ nearness: camera.nearness, immortal: (ground[1] + ground[3]) / 2 > REALM_BORDER, away, rift: riftNow().present });
    }
    const calm = now - movedAt > CALM_AFTER;
    if (!calm) settled = false;
    if ((calm || painting === null) && (!settled || (!still && now - settledAt >= SPOTS_EVERY_MS)) && now - settledAt >= SIGHTS_EVERY_MS) {
      [settled, settledAt] = [calm, now];
      const rift = riftNow();
      page.onSpots(new Map([...names.spots, ['link', { ...rift, present: rift.present && runtime.stay === 'held' }]]));
    }
  };

  /** Looks whether the device keeps up. Everything the painting is made on is made anew for another share, so that waits until the map rests. */
  const pace = (seconds: number, moving: boolean) => {
    slow = seconds > SLOW_FRAME ? slow + 1 : Math.max(0, slow - 2);
    if (slow > SLOW_FRAMES && shares.resting > LEAST_RATIO / ratio) {
      const resting = Math.max(LEAST_RATIO / ratio, shares.resting - RATIO_STEP / ratio);
      [shares, slow, sheet] = [{ resting, moving: Math.min(resting, shares.moving) }, 0, null];
    }
    if (moving) {
      behind = seconds > beat * SWIFT.late ? behind + 1 : Math.max(0, behind - 1 / SWIFT.madeUpBy);
      return;
    }
    beat += (seconds - beat) * 0.05;
    if (behind >= SWIFT.most && shares.moving === shares.resting) [shares, sheet] = [{ ...shares, moving: shares.resting * SWIFT.share }, null];
  };

  const paint = (now: number) => {
    frame = requestAnimationFrame(paint);
    if (!layout) return;
    const resting = sheet !== null && !camera.moving && !camera.growing && !following && camera.view === drawn;
    if (resting && ready && still && now - last < STILL_MS) return;
    const seconds = last > 0 ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    if (!still) clock += seconds;
    lostFor = device?.lost ? lostFor + seconds : 0;
    if (lostFor > GONE_AFTER || painting?.able('link') === false) strand();
    const before = drawn ?? camera.view;
    // The camera waits until there is something to see.
    if (ready) camera.step(now, seconds);
    // A wonder takes the camera along, and gives it back.
    const follows = following && !runtime.watching;
    if (follows && !camera.moving) camera.follow(around([...wandererAt(clock), FOLLOWING]), 1 - Math.exp(-seconds * 3));
    const { answers } = runtime;
    const attended = isAttended();
    if (attended) runtime.hold(clock, now);
    runtime.pass(seconds, (id) => painting?.pace(id) ?? 'ends', pointer && !touching ? pointed : null, attended);
    if (toldStay !== runtime.stay) settled = false;
    tellStay();
    // What the reader has pointed at in the meantime does not stay lit through all that comes.
    if (answers && !runtime.answers) point(null);
    const behindIt = runtime.frame();
    if (camera.growing && layout.course) camera.grow(shareOf(layout.course));
    const showing = runtime.watching || runtime.covered;
    if (toldShowing !== showing) page.onShowing(toldShowing = showing);
    const { view, size, room } = camera;
    if (view !== before) {
      pan = [pan[0] - (view.east - before.east) * view.scale, pan[1] - (view.north - before.north) * view.scale];
      if (!follows) movedAt = now;
    }
    drawn = view;
    aim(now);
    const signage = names.place({ now, clock, movedAt, painted: painting !== null, away, behind: behindIt });
    if (!sheet || !fits(sheet, room)) {
      sheet = room;
      painting?.resize(pixelsOf(room, ratio), shares);
    }
    const onSheet = viewOnSheet(sheet);
    const trembling = runtime.shaken(onSheet);
    const moving = now - movedAt < LINGERS || trembling !== onSheet;
    const over = !pointer || touching ? runtime.lit(now) ?? pointed : pointed;
    const shown = painting === null || painting?.draw(trembling, {
      now, seconds, clock, pan, pointed: over, pointer: pointer ? camera.groundAt(...pointer) : null, held: touching && !!pointer,
      awake: runtime.awake, pressed: runtime.pressed, changed: runtime.changed, unnamed: runtime.unnamed || layout.overlays.chart,
      chosen, moving, flying: camera.flying, passing: camera.flying || !attended, stage: size, signage,
    }) === true;
    report(now);
    if (shown && !ready) {
      ready = true;
      page.onReady();
    }
    // What covers the map is no measure of it, and would stop for a moment if all that this is painted on were made anew.
    if (ready && !still && !runtime.covered) pace(seconds, moving);
  };
  frame = requestAnimationFrame(paint);
  life.defer(() => {
    cancelAnimationFrame(frame);
    lettering?.sheet.close();
    runtime.encounters.link.legend?.sheet.close();
  });

  const fly = (bounds: Extent, by: 'flyTo' | 'meet' = 'flyTo') => {
    // What the reader pointed at moves away.
    point(null);
    // The map opens where it was sent.
    camera[by](bounds, still || !ready ? 0 : undefined);
    prepare();
  };
  return {
    get view() { return camera.view; },
    get awake() { return runtime.awake; },
    get changed() { return runtime.changed; },
    inspect(port) {
      port.postMessage({
        thread: typeof document === 'undefined' ? 'worker' : 'page',
        ready, still, lost: device?.lost ?? false, software: device?.software ?? false,
        width: canvas.width, height: canvas.height, ratio, ...shares, scale: camera.view.scale,
        graphics: device?.describe() ?? null, pictures: painting?.pictures() ?? null,
      } satisfies Snapshot);
      port.close();
    },
    arrange(next) {
      painting?.hands.lift();
      const { size, course } = next;
      // It begins at the size of what opened it.
      if (!layout && course) camera.resize(course.from, mountOf({ ...next, size: course.from }));
      layout = next;
      // What has only been pressed does not begin any more.
      if (!isAttended()) runtime.drop();
      if (next.ratio !== ratio) {
        // The canvas has as many pixels to paint as the screen has now, and whether the device keeps up with those is not known yet.
        ({ ratio } = next);
        [shares, slow, behind, sheet] = [{ resting: 1, moving: 1 }, 0, 0, null];
      }
      camera.resize(size, mountOf(next), course?.from ?? size);
      if (camera.growing) prepare();
      names.arrange(next);
      [settled, drawn] = [false, still ? null : drawn];
    },
    letter(next) {
      // The sheet is kept for graphics that begin anew.
      lettering?.sheet.close();
      lettering = next;
      painting?.letter(next);
      if (still) drawn = null;
    },
    heed(choice) {
      ({ people, chosen } = choice);
      names.heed(choice);
      [settled, toldOf, drawn] = [false, null, still ? null : drawn];
    },
    legend: runtime.encounters.link.inscribe,
    visit: heard((id) => {
      letGo();
      following = id === WANDERER;
      fly(following ? around([...wandererAt(clock + 2), FOLLOWING]) : (id === null ? null : boundsOf(id)) ?? WORLD);
    }),
    seek: heard((id) => {
      letGo();
      fly(runtime.sightOf(id), 'meet');
    }),
    release: heard(() => {
      letGo();
      camera.hold();
    }),
    ascend: heard(() => {
      letGo();
      fly(HEAVEN);
    }),
    pan(x, y, drag) {
      // Two fingers, which no longer hold anything, pinch as always.
      if (runtime.covered || runtime.holding || (spent && drag)) return;
      letGo(touching);
      camera.pan(x, y);
      if (drag) inReach()?.hands.drag({ first: drag === 'start', by: [x, y], ground: groundOf(camera.view, camera.size), scale: camera.view.scale, ratio, clock });
    },
    glide(x, y) { if (!still && !runtime.covered && !runtime.holding && !spent) camera.release(x, y); },
    zoom: heard(zoom),
    approach: heard((nearness) => {
      letGo();
      camera.approach(nearness);
    }),
    hover: heard((at, held = false) => {
      const reached = inReach();
      if (at && reached && runtime.answers && !camera.moving && !camera.growing) {
        // A drag ending over a target or a moving camera crossing one is not a stroke.
        const stroke = !held && !touching && pointer !== null && camera.view === drawn ? {
          from: pointer ? camera.groundAt(...pointer) : undefined,
          clear: (spot: Point) => names.under(camera.at(spot)) === null,
        } : undefined;
        runtime.brush({ at, spot: camera.groundAt(...at), scale: camera.view.scale, ratio, held, clock, stroke }, last, reached);
      } else painting?.hands.lift();
      pointer = at;
      touching = held;
      aimedIn = null;
    }),
    point: heard((id) => {
      painting?.hands.lift();
      pointer = undefined;
      touching = false;
      point(id);
    }),
    grasp(at, finger) {
      spent = runtime.covered;
      // Under a moving map nothing stays where the finger rests.
      if (!spent && !camera.moving && !camera.growing) under(at, finger).grasp?.();
    },
    // Whatever has ended the hold before, the finger that comes up now has done its part.
    loosen(lifted) { spent = runtime.loosen(lifted) || spent; },
    press: heard((at, finger, clicks = 1) => {
      if (spent) return;
      const { id, bySign = false, press, taps, spot } = under(at, finger);
      if (spot && startle(spot)) return;
      if (clicks > 1 && !taps) {
        if (clicks === 2) zoom(2, at);
        return;
      }
      if (!press) {
        if (!runtime.answers && !bySign) return;
        runtime.interrupt();
        page.onPress(id, bySign);
      } else if (press() || runtime.covered) {
        // The ground settles even if the mouse has not moved since the press.
        pointer = undefined;
        touching = false;
        point(null);
        // A wonder gives the camera back to what the reader followed. What covers the map does not.
        if (runtime.covered) following = false;
        tellStay();
      }
    }),
    touch: heard(() => {
      const reached = inReach();
      if (!reached) return;
      runtime.touch(clock, last, reached);
      // A finger that is down as the rift opens is on what covers the map from now on.
      spent ||= runtime.covered;
      tellStay();
    }),
    beckon(from) { runtime.encounters.link.beckon(from, last); },
    doze() {
      painting?.doze();
      // The first frame that is seen again finds everything in place.
      sheet = null;
    },
    strand,
  };
}
