import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { WANDERER, type Extent } from '@daoyuan/world-map/atlas';
import { around } from '../art/ground';
import { PAINTED, wandererAt } from '../art/sites';
import type { Graphics } from '../render/device';
import { createPainting, type Painting } from '../render/painting';
import { groundOf, type View } from '../render/look';
import { boundsOf, landAt, paintedAt } from './bounds';
import { createCamera, HEAVEN, sameSize, WORLD, type Mount } from './camera';
import { listenToGestures } from './gestures';
import type { Size } from './labels';
import { createNames, type Choice } from './names';
import { atRest, overlaysOf, pointOn, sizeOf, type Overlays } from './overlays';

/** At rest the effects keep this time between frames: every frame of an ordinary display, every other one of a fast display. A still map only looks for new tiles. */
const [RESTING_MS, STILL_MS] = [13, 200];
/** How often what the mouse rests on is looked up again while the camera or, unless the map is still, 天机阁 moves. */
const AIMS_EVERY_MS = 110;
/** Half the width of the view that follows 天机阁, in 亿里. */
const FOLLOWING = 330;
/** A device that takes longer than so many seconds for a frame, so many frames in a row, paints fewer pixels. */
const [SLOW_FRAME, SLOW_FRAMES] = [0.045, 45];
const [LEAST_RATIO, MOST_RATIO, RATIO_STEP] = [0.75, 2, 0.35];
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
function mountOf({ mini, tale }: Overlays, { width, height }: Size): Mount {
  if (mini) return { left: 0, right: TOOLS.mini, bottom: 0, closest: MINIMAP_CLOSEST };
  if (!tale) return { left: 0, right: width > NARROW ? TOOLS.full : 0, bottom: 0 };
  if (tale.x + tale.width / 2 > width * BESIDE) return { left: 0, right: 0, bottom: Math.min(height - tale.y + tale.height / 2, height * TOLD_HEIGHT) };
  return { left: Math.min(TOLD, width * TOLD_SHARE), right: TOOLS.told, bottom: 0 };
}

/** What the reader sees: how near, from 0 to 1, and the ground that shows, or will once a flight ends. */
export type Sight = Readonly<{ nearness: number; ground: Extent }>;

export type Scene = Readonly<{
  /** Hears who lives where and what is chosen, whenever that changes. */
  heed(choice: Choice): void;
  /** Flies to a location, or to the whole mortal world. */
  visit(id: string | null): void;
  /** Goes along with the stage as it sets out for a new size, and shows the same ground there. */
  resize(): void;
  /** Stays where the view is, on no location. */
  release(): void;
  ascend(): void;
  zoom(factor: number): void;
  /** Zooms at once to a nearness between 0 and 1. */
  approach(nearness: number): void;
  /** What the picture shows at a point of the screen: a place, or the land around it as long as that has a name. */
  under(x: number, y: number): string | null;
  /** Answers a reader who points at a location: its name shows, and the light falls on it where it is `open` to be chosen. */
  point(id: string | null, open: boolean): void;
  close(): void;
}>;

/**
 * Runs the map on its stage: one loop moves the camera, paints with the graphics it is given, and keeps the names
 * and the distance lines at their places. Without graphics the names and marks still work, on a dark ground.
 */
export function createScene(stage: HTMLElement, graphics: Graphics, { onReady, onSight, onShift }: Readonly<{
  onReady: () => void;
  onSight: (sight: Sight) => void;
  /** Hears that something else may lie under a mouse that rests, but not during a flight, which only passes by. */
  onShift: () => void;
}>): Scene {
  const life = createLifetime(liveRunner);
  /** Whether nothing moves by itself: the reader asked for it, or there is no graphics card to paint that with. */
  let still = prefersReducedMotion();
  const canvas = life.acquire(() => {
    const made = document.createElement('canvas');
    made.setAttribute('aria-hidden', 'true');
    stage.prepend(made);
    return made;
  }, (made) => { made.remove(); });
  const lines = stage.querySelector('svg');

  let ratio = Math.min(MOST_RATIO, window.devicePixelRatio || 1);
  const camera = createCamera(ratio);
  const names = createNames(stage, camera);
  /** Nothing while the graphics are being opened, and null where there are none. */
  let painting: Painting | null | undefined;

  let clock = Math.random() * 9000;
  let following = false;
  const letGo = () => { following = false; };
  let reported: View | null = null;
  let pan: [number, number] = [0, 0];
  let [movedAt, last, slow, frame] = [0, 0, 0, 0];
  let ready = false;
  let drawn: View | null = null;
  /** The view that the distance lines were last fitted to. */
  let traced: View | null = null;
  /** The view that the mouse was last looked up in, and when. */
  let [aimedIn, aimedAt]: [View | null, number] = [null, 0];
  let pointed: string | null = null;
  let chosen: Choice['chosen'] = new Set();

  const pixelsOf = ({ width, height }: Size) => ({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), ratio });
  /** The size the canvas was given, in CSS pixels; null while it needs one. */
  let sheet: Size | null = null;
  /**
   * Sizes the canvas, at as many pixels to a CSS pixel as the device keeps up with. That empties it and makes everything
   * it is painted from anew, so it is done just before a frame is drawn, and seldom on the way to another size: a stage
   * that grows gets its last size at once, and one that shrinks a new one when it shows less than half of the old. The
   * canvas never stretches with the stage, because the names do not either.
   */
  const sizeCanvas = (size: Size) => {
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    painting?.resize(pixelsOf(size));
    return size;
  };
  /** Whether the canvas may stay as it is for the next frame. */
  const fits = (given: Size, room: Size) => (camera.growing
    ? given.width >= room.width && given.height >= room.height && given.width * given.height < room.width * room.height * 2
    : sameSize(given, room));
  /** What the whole canvas shows, whose north-west corner is the stage's. */
  const viewOnSheet = ({ width, height }: Size): View => {
    const { view, size } = camera;
    if (!camera.growing) return view;
    return { ...view, east: view.east + (width - size.width) / 2 / view.scale, north: view.north - (height - size.height) / 2 / view.scale };
  };
  const prepare = () => { painting?.prepare(camera.bound, pixelsOf(camera.boundSize)); };
  /** Fits the view and the names to the stage and to what lies over it, or will once the stage has its new size. */
  const arrange = () => {
    const now = sizeOf(stage);
    if (now.width === 0 || now.height === 0) return;
    const { size, mount } = atRest(stage.parentElement, () => {
      const rest = sizeOf(stage);
      return { size: rest, mount: mountOf(overlaysOf(stage), rest) };
    });
    camera.resize(size, mount, now);
    if (camera.growing) prepare();
    names.arrange(overlaysOf(stage));
  };
  graphics(canvas, life, (device, session) => {
    if (device?.software) still = true;
    // The map then takes its new size at once as well, instead of painting every step on the way.
    stage.parentElement?.toggleAttribute('data-still', still);
    painting = device ? createPainting(device, session, still) : null;
    sheet = null;
  });
  const observer = life.acquire(() => new ResizeObserver(() => { if (!camera.growing) arrange(); }), (made) => { made.disconnect(); });
  observer.observe(stage);
  // The window may change while the stage is still on its way to fill it.
  life.listen(window, 'resize', arrange);
  listenToGestures(stage, camera, life, { still: () => still, onTake: letGo });

  const paint = (now: number) => {
    frame = requestAnimationFrame(paint);
    const resting = sheet !== null && !camera.moving && !camera.growing && !following && camera.view === drawn;
    if (resting && ready && now - last < (still ? STILL_MS : RESTING_MS)) return;
    const seconds = last > 0 ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    if (!still) clock += seconds;
    const before = drawn ?? camera.view;
    // The camera waits until there is something to see.
    if (ready) camera.step(now, seconds);
    if (following && !camera.moving) camera.follow(around([...wandererAt(clock), FOLLOWING]), 1 - Math.exp(-seconds * 3));
    if (camera.growing) {
      camera.grow(sizeOf(stage));
      names.arrange(overlaysOf(stage));
    }
    const { view, size } = camera;
    pan = [pan[0] - (view.east - before.east) * view.scale, pan[1] - (view.north - before.north) * view.scale];
    const { room } = camera;
    if (!sheet || !fits(sheet, room)) sheet = sizeCanvas(room);
    const shown = painting === null || painting?.draw(viewOnSheet(sheet), { now, seconds, clock, pan, pointed, chosen, passing: camera.flying }) === true;
    if (view !== before && !following) movedAt = now;
    drawn = view;
    const { bound, boundSize } = camera;
    if (view !== before || bound !== reported) {
      reported = bound;
      onSight({ nearness: camera.nearness, ground: groundOf(bound, boundSize) });
    }
    names.place(now, clock, movedAt, painting !== null);
    if ((view !== aimedIn || !still) && !camera.flying && now - aimedAt >= AIMS_EVERY_MS) {
      [aimedIn, aimedAt] = [view, now];
      onShift();
    }
    if (view !== traced) {
      traced = view;
      const [west, south, east, north] = groundOf(view, size);
      lines?.setAttribute('viewBox', `${west} ${-north} ${east - west} ${north - south}`);
    }
    if (shown && !ready) {
      ready = true;
      onReady();
    }
    slow = seconds > SLOW_FRAME && ready && !still ? slow + 1 : Math.max(0, slow - 2);
    if (slow > SLOW_FRAMES && ratio > LEAST_RATIO) {
      ratio = Math.max(LEAST_RATIO, ratio - RATIO_STEP);
      slow = 0;
      sheet = null;
    }
  };

  // It begins at the size of what opened it.
  const opening = sizeOf(stage);
  if (opening.width > 0 && opening.height > 0) camera.resize(opening, mountOf(overlaysOf(stage), opening));
  arrange();
  frame = requestAnimationFrame(paint);
  life.defer(() => { cancelAnimationFrame(frame); });

  const point = (id: string | null, open: boolean) => {
    // A still map is seldom painted anew, but it answers at once.
    if (names.point(id) && still) drawn = null;
    stage.toggleAttribute('data-over', open);
    // A land has no picture of its own, so only its name answers.
    pointed = open && id !== null && PAINTED.includes(id) ? id : null;
  };
  const fly = (bounds: Extent) => {
    // What the reader pointed at moves away.
    point(null, false);
    // The map opens where it was sent.
    camera.flyTo(bounds, still || !ready ? 0 : undefined);
    prepare();
  };
  return {
    heed(choice) {
      ({ chosen } = choice);
      names.heed(choice);
    },
    visit(id) {
      following = id === WANDERER;
      arrange();
      fly(following ? around([...wandererAt(clock + 2), FOLLOWING]) : (id === null ? null : boundsOf(id)) ?? WORLD);
    },
    resize: arrange,
    release() {
      letGo();
      camera.hold();
      arrange();
    },
    ascend() {
      letGo();
      fly(HEAVEN);
    },
    zoom(factor) {
      letGo();
      camera.zoom(factor, undefined, undefined, !still);
    },
    approach(nearness) {
      letGo();
      camera.approach(nearness);
    },
    under(x, y) {
      const spot = camera.groundAt(...pointOn(stage, x, y));
      return paintedAt(spot, clock, camera.view.scale) ?? (names.far ? landAt(spot) : null);
    },
    point,
    close: () => { life.close(); },
  };
}
