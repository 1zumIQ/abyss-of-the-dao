import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { WANDERER, type Extent } from '@daoyuan/world-map/atlas';
import { wandererAt } from '../art/sites';
import type { Graphics } from '../render/device';
import { createPainting, type Painting } from '../render/painting';
import type { View } from '../render/look';
import { around, boundsOf, landAt } from './bounds';
import { createCamera, HEAVEN, WORLD, type Margins } from './camera';
import { listenToGestures } from './gestures';
import { createNames } from './names';
import { overlaysOf, type Overlays } from './overlays';

/** At rest the effects keep this time between frames: every frame of an ordinary display, every other one of a fast display. A still map only looks for new tiles. */
const [RESTING_MS, STILL_MS] = [13, 200];
/** Milliseconds in which the stage still grows out of the button that opened it. The view keeps to its size then, instead of easing after it. */
const OPENING_MS = 700;
/** Half the width of the view that follows 天机阁, in 亿里. */
const FOLLOWING = 330;
/** A device that takes longer than so many seconds for a frame, so many frames in a row, paints fewer pixels. */
const [SLOW_FRAME, SLOW_FRAMES] = [0.045, 45];
const [LEAST_RATIO, MOST_RATIO, RATIO_STEP] = [0.75, 2, 0.35];
/** CSS pixels the tools take at the right of the minimap and of a full screen, beside an inscription and without one. */
const TOOLS = { mini: 48, full: 68, told: 84 };
/** The most an inscription takes of the left of a full screen, in CSS pixels and as a share of its width. */
const [TOLD, TOLD_SHARE] = [650, 0.45];
/** An inscription that reaches beyond this share of the stage lies along its bottom instead. */
const BESIDE = 0.65;
/** A stage up to this wide, in CSS pixels, has no room to spare beside its tools. */
const NARROW = 720;

/** The edges of a stage that its tools and inscription lie over. */
function marginsOf({ mini, tale }: Overlays, width: number, height: number): Margins {
  if (mini) return { left: 0, right: TOOLS.mini, bottom: 0 };
  if (!tale) return { left: 0, right: width > NARROW ? TOOLS.full : 0, bottom: 0 };
  if (tale.x + tale.width / 2 > width * BESIDE) return { left: 0, right: 0, bottom: height - tale.y + tale.height / 2 };
  return { left: Math.min(TOLD, width * TOLD_SHARE), right: TOOLS.told, bottom: 0 };
}

/** What the reader sees: how near, from 0 to 1, and the ground that shows, or will once a flight ends. */
export type Sight = Readonly<{ nearness: number; ground: Extent }>;

export type Scene = Readonly<{
  /** Flies to a location, or to the whole mortal world. */
  visit(id: string | null): void;
  /** Fits the location to a stage of a new size, and flies back to it if the reader has left it. */
  frame(id: string | null): void;
  /** Stays where the view is, on no location. */
  release(): void;
  ascend(): void;
  zoom(factor: number): void;
  /** Zooms at once to a nearness between 0 and 1. */
  approach(nearness: number): void;
  /** The land under a point of the stage, in CSS pixels from its corner. */
  landAt(x: number, y: number): string | null;
  close(): void;
}>;

/**
 * Runs the map on its stage: one loop moves the camera, paints with the graphics it is given, and keeps the names
 * and the distance lines at their places. Without graphics the names and marks still work, on a dark ground.
 */
export function createScene(stage: HTMLElement, graphics: Graphics, { onReady, onSight }: Readonly<{ onReady: () => void; onSight: (sight: Sight) => void }>): Scene {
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
  /** The location the view is framed for, null for the whole world; undefined once the reader has moved it. */
  let framed: string | null | undefined = null;
  const letGo = () => {
    following = false;
    framed = undefined;
  };
  let reported: View | null = null;
  let pan: [number, number] = [0, 0];
  let [movedAt, last, slow, frame] = [0, 0, 0, 0];
  let ready = false;
  const madeAt = performance.now();
  let drawn: View | null = null;

  /** Whether the canvas has the stage's size. */
  let sized = false;
  /**
   * Sizes the canvas for the stage, at as many pixels to a CSS pixel as the device keeps up with. That empties it, so
   * it is done just before a frame is drawn: until then the last frame stretches with the stage.
   */
  const sizeCanvas = () => {
    sized = true;
    const { width, height } = camera.size;
    painting?.resize({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), ratio });
  };
  /** Fits the view and the names to the stage and to what lies over it. */
  const arrange = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (width === 0 || height === 0) return;
    const overlays = overlaysOf(stage);
    camera.resize({ width, height }, { margins: marginsOf(overlays, width, height), eased: ready && !still && performance.now() - madeAt > OPENING_MS });
    names.arrange(overlays);
  };
  graphics(canvas, life, (device, session) => {
    if (device?.software) still = true;
    painting = device ? createPainting(device, session, still) : null;
    sized = false;
  });
  const observer = life.acquire(() => new ResizeObserver(() => {
    sized = false;
    arrange();
  }), (made) => { made.disconnect(); });
  observer.observe(stage);
  listenToGestures(stage, camera, life, { still: () => still, onTake: letGo });

  const paint = (now: number) => {
    frame = requestAnimationFrame(paint);
    const resting = sized && !camera.moving && !following && camera.view === drawn;
    if (resting && ready && now - last < (still ? STILL_MS : RESTING_MS)) return;
    const seconds = last > 0 ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    if (!still) clock += seconds;
    const before = drawn ?? camera.view;
    // The camera waits until there is something to see.
    if (ready) camera.step(now, seconds);
    if (following && !camera.moving) {
      const [east, north] = wandererAt(clock);
      camera.follow(east, north, 1 - Math.exp(-seconds * 3));
    }
    const { view, size } = camera;
    pan = [pan[0] - (view.east - before.east) * view.scale, pan[1] - (view.north - before.north) * view.scale];
    if (!sized) sizeCanvas();
    const shown = painting === null || painting?.draw(view, { now, seconds, clock, pan }) === true;
    if (view !== before && !following) movedAt = now;
    drawn = view;
    const { bound } = camera;
    if (view !== before || bound !== reported) {
      reported = bound;
      const [halfWidth, halfHeight] = [size.width / 2 / bound.scale, size.height / 2 / bound.scale];
      onSight({ nearness: camera.nearness, ground: [bound.east - halfWidth, bound.north - halfHeight, bound.east + halfWidth, bound.north + halfHeight] });
    }
    names.place(now, clock, movedAt);
    lines?.setAttribute('viewBox', `${view.east - size.width / 2 / view.scale} ${-view.north - size.height / 2 / view.scale} ${size.width / view.scale} ${size.height / view.scale}`);
    if (shown && !ready) {
      ready = true;
      onReady();
    }
    slow = seconds > SLOW_FRAME && ready && !still ? slow + 1 : Math.max(0, slow - 2);
    if (slow > SLOW_FRAMES && ratio > LEAST_RATIO) {
      ratio = Math.max(LEAST_RATIO, ratio - RATIO_STEP);
      slow = 0;
      sized = false;
    }
  };

  arrange();
  camera.flyTo(WORLD, 0);
  frame = requestAnimationFrame(paint);
  life.defer(() => { cancelAnimationFrame(frame); });

  const fly = (bounds: Extent) => {
    painting?.prepare(camera.fitting(bounds));
    // The map opens where it was sent.
    camera.flyTo(bounds, still || !ready ? 0 : undefined);
  };
  const visit = (id: string | null) => {
    following = id === WANDERER;
    framed = id;
    arrange();
    fly(following ? around(...wandererAt(clock + 2), FOLLOWING) : (id === null ? null : boundsOf(id)) ?? WORLD);
  };
  return {
    visit,
    frame(id) {
      if (id === framed) arrange();
      else visit(id);
    },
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
    landAt(x, y) {
      const { view, size } = camera;
      return landAt(view.east + (x - size.width / 2) / view.scale, view.north - (y - size.height / 2) / view.scale);
    },
    close: () => { life.close(); },
  };
}
