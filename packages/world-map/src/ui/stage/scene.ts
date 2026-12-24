import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { LANDS, WANDERER, type Extent } from '@daoyuan/world-map/atlas';
import { SITES, wandererAt } from '../art/sites';
import type { Graphics } from '../render/device';
import { createPainting, type Painting } from '../render/painting';
import type { View } from '../render/look';
import { createCamera, HEAVEN, WORLD } from './camera';
import { listenToGestures } from './gestures';
import { createNames } from './names';

/** At rest the effects keep this time between frames: every frame of an ordinary display, every other one of a fast display. A still map only looks for new tiles. */
const [RESTING_MS, STILL_MS] = [13, 200];
/** The map opens a little closer than it settles, and draws back while the painting fades in. */
const [OPENING_ZOOM, OPENING_MS] = [1.3, 2600];
/** 亿里 around a land and, as a share of its own size, around a place that is visited. */
const [LAND_MARGIN, SITE_MARGIN] = [180, 1.12];
/** Half the width of the view that follows 天机阁, in 亿里. */
const FOLLOWING = 330;
/** A device that takes longer than so many seconds for a frame, so many frames in a row, paints fewer pixels. */
const [SLOW_FRAME, SLOW_FRAMES] = [0.045, 45];
const [LEAST_RATIO, MOST_RATIO, RATIO_STEP] = [0.75, 2, 0.35];

const around = (east: number, north: number, half: number): Extent => [east - half, north - half, east + half, north + half];

/** The bounds that show a location whole. */
function boundsOf(id: string): Extent | null {
  const land = LANDS.find((candidate) => candidate.id === id);
  if (land?.extent) {
    const [west, south, east, north] = land.extent;
    return [west - LAND_MARGIN, south - LAND_MARGIN, east + LAND_MARGIN, north + LAND_MARGIN];
  }
  const view = SITES[id]?.view;
  return view ? around(view[0], view[1], view[2] * SITE_MARGIN) : null;
}

export type Scene = Readonly<{
  /** Flies to a location, or to the whole mortal world. */
  visit(id: string | null): void;
  ascend(): void;
  zoom(factor: number): void;
  close(): void;
}>;

/**
 * Runs the map on its stage: one loop moves the camera, paints with the graphics it is given, and keeps the names
 * and the distance lines at their places. Without graphics the names and marks still work, on a dark ground.
 */
export function createScene(stage: HTMLElement, graphics: Graphics, onReady: () => void): Scene {
  const life = createLifetime(liveRunner);
  const still = prefersReducedMotion();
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
  let pan: [number, number] = [0, 0];
  let [movedAt, last, slow, frame] = [0, 0, 0, 0];
  let ready = false;
  let drawn: View | null = null;

  /** Sizes the canvas for the stage, at as many pixels to a CSS pixel as the device keeps up with. */
  const sizeCanvas = () => {
    const { width, height } = camera.size;
    painting?.resize({ width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)), ratio });
  };
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (width === 0 || height === 0) return;
    camera.resize({ width, height });
    sizeCanvas();
    names.resize();
  };
  graphics(canvas, life, (device, session) => {
    painting = device ? createPainting(device, session, still) : null;
    sizeCanvas();
  });
  const observer = life.acquire(() => new ResizeObserver(resize), (made) => { made.disconnect(); });
  observer.observe(stage);
  listenToGestures(stage, camera, life, { still, onTake: () => { following = false; } });

  const paint = (now: number) => {
    frame = requestAnimationFrame(paint);
    const resting = !camera.moving && !following && camera.view === drawn;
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
    const shown = painting === null || painting?.draw(view, { now, seconds, clock, pan }) === true;
    if (view !== before && !following) movedAt = now;
    drawn = view;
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
      sizeCanvas();
    }
  };

  resize();
  camera.flyTo(WORLD, 0);
  if (!still) {
    camera.zoom(OPENING_ZOOM, undefined, undefined, false);
    camera.flyTo(WORLD, OPENING_MS);
  }
  frame = requestAnimationFrame(paint);
  life.defer(() => { cancelAnimationFrame(frame); });

  const fly = (bounds: Extent) => {
    painting?.prepare(camera.fitting(bounds));
    camera.flyTo(bounds, still ? 0 : undefined);
    names.renew();
  };
  return {
    visit(id) {
      following = id === WANDERER;
      fly(following ? around(...wandererAt(clock + 2), FOLLOWING) : (id === null ? null : boundsOf(id)) ?? WORLD);
    },
    ascend() {
      following = false;
      fly(HEAVEN);
    },
    zoom(factor) {
      following = false;
      camera.zoom(factor, undefined, undefined, !still);
    },
    close: () => { life.close(); },
  };
}
