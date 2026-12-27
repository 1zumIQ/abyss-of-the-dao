import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { WANDERER, type Extent, type Point } from '@daoyuan/world-map/atlas';
import { around, overlap } from '../art/ground';
import { PAINTED, wandererAt } from '../art/sites';
import type { WonderId } from '../art/wonders';
import { WAITS_AT } from '../life/kun';
import { awakeAt, hasShot, shotAt, SHOTS, type Framed, type WonderTimes } from '../life/wonders';
import type { Shares } from '../render/device';
import { openGraphics } from '../render/graphics';
import { groundOf, type View } from '../render/look';
import { createPainting, type Painting } from '../render/painting';
import type { Lettering } from '../render/signs';
import { boundsOf, landAt, paintedAt, regionOf, wonderAt } from './bounds';
import { createCamera, HEAVEN, REALM_BORDER, sameSize, WORLD, type Mount } from './camera';
import type { Beginning, Choice, Layout, Orders, Reports } from './contract';
import type { Size } from './labels';
import { createNames } from './names';
import { sharedNow, type Course } from './overlays';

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
function shareOf({ begun, milliseconds, shares }: Course): number {
  const step = (Math.max(0, sharedNow() - begun) / milliseconds) * (shares.length - 1);
  const [before, after] = [shares[Math.floor(step)] ?? 1, shares[Math.floor(step) + 1] ?? 1];
  return step >= shares.length - 1 ? 1 : before + (after - before) * (step % 1);
}

/**
 * The map itself: one loop moves the camera, finds the names their places and paints all of it. It knows no page, but hears from one what
 * the reader does and tells it what comes of that. Without graphics it goes on telling where everything lies, so that the page can show the names by itself.
 */
export function runMap({ canvas, ratio, still: asked }: Beginning, page: Reports, life: Lifetime): Orders {
  /** Whether nothing moves by itself: the reader asked for it, or there is no graphics card to paint that with. */
  let still = asked;
  const camera = createCamera(ratio);
  const names = createNames(camera);
  /** Nothing while the graphics are being opened, and null where there are none. */
  let painting: Painting | null | undefined;
  let lettering: Lettering | undefined;

  let clock = Math.random() * 9000;
  let following = false;
  let watching: { wonder: Framed; from: View } | undefined;
  const letGo = () => { following = false; watching = undefined; };
  let layout: Layout | undefined;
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
  /** Where the mouse rests, the view that it was last looked up in, and when; no view where it has moved. */
  let mouse: Point | null = null;
  let [aimedIn, aimedAt]: [View | null, number] = [null, 0];
  let pointed: string | null = null;
  let open = false;
  /** What the clock showed when the reader last woke each wonder. */
  const pressed: WonderTimes = {};
  /** Whether the Kun was pressed and its water has not come yet. */
  let lingers = false;
  let { people, chosen }: Choice = { people: new Map(), chosen: new Set() };

  const pixelsOf = ({ width, height }: Size) => ({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), ratio });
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
  const prepare = () => { painting?.prepare(camera.bound, pixelsOf(camera.boundSize)); };
  const isOpen = (id: string | null) => id !== null && people.has(id) && !chosen.has(id);

  const point = (id: string | null, bySign = false, wonder: WonderId | null = null) => {
    // A still map is seldom painted anew, but it answers at once.
    if (names.point(id)) [settled, drawn] = [false, still ? null : drawn];
    const chooses = isOpen(id);
    const answers = chooses || (bySign && id !== null && chosen.has(id)) || wonder !== null;
    if (answers !== open) {
      open = answers;
      page.onOpen(open);
    }
    // A land has no picture of its own, so only its name answers.
    pointed = chooses && id !== null && PAINTED.includes(id) ? id : wonder;
  };
  /** What lies at a point of the stage: a mark or a name, a place in the picture, a wonder that can wake there, or the land around it as long as that has a name. */
  const under = (at: Point, finger = false): Parameters<typeof point> => {
    const sign = names.under(at, finger);
    if (sign !== null) return [sign, true];
    const spot = camera.groundAt(...at);
    const place = paintedAt(spot, clock, camera.view.scale);
    const wonder = painting && !still ? wonderAt(spot, camera.view.scale, place) : null;
    return wonder === null ? [place ?? (names.far ? landAt(spot) : null)] : [null, false, wonder];
  };
  const aim = (now: number) => {
    const { view } = camera;
    if (watching || !mouse || (aimedIn !== null && ((view === aimedIn && still) || camera.flying || now - aimedAt < AIMS_EVERY_MS))) return;
    [aimedIn, aimedAt] = [view, now];
    point(...under(mouse));
  };

  openGraphics(canvas, life, (device, session) => {
    if (device?.software) still = true;
    if (device) page.onStill(still);
    else page.onBare();
    painting = device ? createPainting(device, session, still) : null;
    if (lettering) painting?.letter(lettering);
    sheet = null;
  });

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
      page.onSight({ nearness: camera.nearness, immortal: (ground[1] + ground[3]) / 2 > REALM_BORDER, away });
    }
    const calm = now - movedAt > CALM_AFTER;
    if (!calm) settled = false;
    if ((calm || painting === null) && (!settled || (!still && now - settledAt >= SPOTS_EVERY_MS)) && now - settledAt >= SIGHTS_EVERY_MS) {
      [settled, settledAt] = [calm, now];
      page.onSpots(names.spots);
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
    const before = drawn ?? camera.view;
    // The camera waits until there is something to see.
    if (ready) camera.step(now, seconds);
    if (following && !camera.moving) camera.follow(around([...wandererAt(clock), FOLLOWING]), 1 - Math.exp(-seconds * 3));
    if (lingers) {
      // The Kun lingers in the deep until its water has come, and sinks back where that cannot be had.
      if (painting?.leaps) lingers = false;
      else if (clock - (pressed.kun ?? clock) > WAITS_AT) {
        if (painting?.leaps === false) [pressed.kun, lingers] = [undefined, false];
        else pressed.kun = clock - WAITS_AT;
      }
    }
    const awake = awakeAt(clock, pressed);
    let covered: string | null = null;
    if (watching) {
      const since = awake[watching.wonder];
      const shot = shotAt(watching.wonder, since, camera.aspect);
      camera.frame(watching.from, shot.bounds, shot.share);
      covered = shot.behind;
      if (since === undefined) watching = undefined;
    }
    if (camera.growing && layout.course) camera.grow(shareOf(layout.course));
    const { view, size, room } = camera;
    if (view !== before) {
      pan = [pan[0] - (view.east - before.east) * view.scale, pan[1] - (view.north - before.north) * view.scale];
      if (!following) movedAt = now;
    }
    const moving = now - movedAt < LINGERS;
    drawn = view;
    aim(now);
    const signage = names.place({ now, clock, movedAt, painted: painting !== null, away, behind: covered });
    if (!sheet || !fits(sheet, room)) {
      sheet = room;
      painting?.resize(pixelsOf(room), shares);
    }
    const shown = painting === null || painting?.draw(viewOnSheet(sheet), { now, seconds, clock, pan, pointed, awake, chosen, moving, passing: camera.flying, stage: size, signage }) === true;
    report(now);
    if (shown && !ready) {
      ready = true;
      page.onReady();
    }
    if (ready && !still) pace(seconds, moving);
  };
  frame = requestAnimationFrame(paint);
  life.defer(() => { cancelAnimationFrame(frame); });

  const fly = (bounds: Extent) => {
    // What the reader pointed at moves away.
    point(null);
    // The map opens where it was sent.
    camera.flyTo(bounds, still || !ready ? 0 : undefined);
    prepare();
  };
  return {
    arrange(next) {
      const { size, course } = next;
      if (layout && !sameSize(layout.size, size)) watching = undefined;
      // It begins at the size of what opened it.
      if (!layout && course) camera.resize(course.from, mountOf({ ...next, size: course.from }));
      layout = next;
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
    visit(id) {
      watching = undefined;
      following = id === WANDERER;
      fly(following ? around([...wandererAt(clock + 2), FOLLOWING]) : (id === null ? null : boundsOf(id)) ?? WORLD);
    },
    release() {
      letGo();
      camera.hold();
    },
    ascend() {
      letGo();
      fly(HEAVEN);
    },
    pan(x, y) {
      letGo();
      camera.pan(x, y);
    },
    glide(x, y) { if (!still) camera.release(x, y); },
    zoom(factor, about, eased = true) {
      letGo();
      camera.zoom(factor, about?.[0], about?.[1], eased && !still);
    },
    approach(nearness) {
      letGo();
      camera.approach(nearness);
    },
    hover(at) {
      mouse = at;
      aimedIn = null;
    },
    point(id) {
      mouse = null;
      point(id);
    },
    press(at, finger) {
      const [id, bySign = false, wonder = null] = under(at, finger);
      // A second tap on the moving picture cannot let go of a selection. The map's names and marks still work.
      if (watching && !bySign) return;
      // A wonder chooses nothing, and is no empty ground that lets go of what is chosen. One that is awake goes on.
      if (wonder === null) page.onPress(id, bySign);
      else if (awakeAt(clock, pressed)[wonder] === undefined) {
        pressed[wonder] = clock;
        if (wonder === 'kun') lingers = true;
        if (hasShot(wonder)) {
          following = false;
          if (camera.moving) camera.hold();
          watching = { wonder, from: camera.view };
          // Let the ground settle even if the mouse has not moved since the press.
          if (!SHOTS[wonder].resumeHover) mouse = null;
          point(null);
        }
      }
    },
  };
}
