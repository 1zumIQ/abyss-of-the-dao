import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { LANDS, PLACES } from '@daoyuan/world-map/atlas';
import { SITES, wandererAt } from './art/sites';
import { createCamera, HEAVEN, type Bounds, type View } from './camera';
import { leaderEnd, placeNames, slotOffset, type Box, type Mark } from './labels';
import { createPainting } from './painting';

/** The place that has no place. */
const WANDERER = 'tianji';
/** Where each land's name stands on the painting, clear of its places. */
export const LAND_NAMES: Readonly<Record<string, readonly [east: number, north: number]>> = {
  zhongzhou: [0, 780], qingmu: [3900, -1500], nanli: [0, -3150], beiming: [0, 3800], ximo: [-2950, 640],
  juntian: [740, 8980], qinghua: [4500, 8640], yanji: [740, 7290], taibai: [-2850, 8800], xuanming: [740, 10_420], yaochi: [1960, 12_180],
};
const LABELS_EVERY_MS = 110;
const DRAG_FROM = 5;

/** The bounds that show a location whole. */
function boundsOf(id: string): Bounds | null {
  const land = LANDS.find((candidate) => candidate.id === id);
  if (land?.extent) {
    const [west, south, east, north] = land.extent;
    return [west - 180, south - 180, east + 180, north + 180];
  }
  const view = SITES[id]?.view;
  if (!view) return null;
  const [east, north, half] = view;
  return [east - half * 1.12, north - half * 1.12, east + half * 1.12, north + half * 1.12];
}

const anchorOf = (id: string, clock: number) => (id === WANDERER ? wandererAt(clock) : SITES[id]?.anchor ?? PLACES.find((place) => place.id === id)?.at ?? null);

export type Scene = Readonly<{
  /** Flies to a location, or to the whole mortal world. */
  visit(id: string | null): void;
  ascend(): void;
  zoom(factor: number): void;
  close(): void;
}>;

/**
 * Runs the map on its stage: one loop moves the camera, paints, and keeps the names
 * at their places. The stage holds the marks (`data-mark`), the lands'
 * names (`data-land`) and the distance lines, which React renders and never moves.
 */
export function createScene(stage: HTMLElement, world: Bounds, onReady: () => void): Scene {
  const life = createLifetime(liveRunner);
  const still = prefersReducedMotion();
  // A touch leaves its target hovered, so only a real pointer counts.
  const active = window.matchMedia('(hover: hover)').matches ? '[aria-current], [data-chosen], :hover, :focus-visible' : '[aria-current], [data-chosen], :focus-visible';
  // Each scene paints on its own canvas, because a context cannot be used again once it is released.
  const canvas = life.acquire(() => {
    const made = document.createElement('canvas');
    made.setAttribute('aria-hidden', 'true');
    stage.prepend(made);
    return made;
  }, (made) => {
    made.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    made.remove();
  });
  const lines = stage.querySelector('svg');
  const tools = stage.querySelector<HTMLElement>('[data-tools]');
  const marks = [...stage.querySelectorAll<HTMLElement>('[data-mark]')].map((element) => ({ element, id: element.dataset.mark ?? '', name: element.querySelector<HTMLElement>('[data-name]') }));
  const lands = [...stage.querySelectorAll<HTMLElement>('[data-land]')].map((element) => ({ element, id: element.dataset.land ?? '' }));

  let ratio = Math.min(2, window.devicePixelRatio || 1);
  const camera = createCamera(ratio);
  let painting = createPainting(canvas);
  life.defer(() => { painting?.close(); });

  let clock = Math.random() * 9000;
  let following = false;
  let pan: [number, number] = [0, 0];
  let sizes = new Map<string, { width: number; height: number }>();
  let slots = new Map<string, number | null>();
  let [placedAt, movedAt, last, slow, frame, skipped] = [0, 0, 0, 0, 0, 0];
  let [ready, close, settled] = [false, false, false];
  let drawn: View | null = null;

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = stage;
    if (width === 0 || height === 0) return;
    camera.resize({ width, height });
    painting?.resize(width, height, ratio);
    sizes = new Map();
    placedAt = 0;
  };
  const observer = life.acquire(() => new ResizeObserver(resize), (made) => { made.disconnect(); });
  observer.observe(stage);
  // A phone may take the graphics context away while the page is in the background.
  life.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); });
  life.listen(canvas, 'webglcontextrestored', () => {
    painting?.close();
    painting = createPainting(canvas);
    resize();
  });

  function nameMarks(now: number) {
    const { view, size } = camera;
    const x = (east: number) => (east - view.east) * view.scale + size.width / 2;
    const y = (north: number) => (view.north - north) * view.scale + size.height / 2;

    if ((view.scale > 0.85) !== close) {
      close = !close;
      stage.toggleAttribute('data-close', close);
      sizes = new Map();
    }
    const reserved: Box[] = tools ? [{ x: tools.offsetLeft + tools.offsetWidth / 2, y: tools.offsetTop + tools.offsetHeight / 2, width: tools.offsetWidth, height: tools.offsetHeight }] : [];
    // From far away a land's name shrinks with its land, down to a size that still reads.
    const shrink = Math.min(1, Math.max(0.6, (3000 * view.scale * 0.66) / Math.max(1, lands[0]?.element.offsetWidth ?? 1)));
    stage.toggleAttribute('data-far', shrink < 0.8);
    for (const { element, id } of lands) {
      const [east, north] = LAND_NAMES[id];
      // A land's name fades as the land outgrows the stage and its places take over.
      const spread = (3000 * view.scale) / Math.max(size.width, 480);
      const opacity = Math.min(1, Math.max(0, (1.25 - spread) / 0.45)) * Math.min(1, Math.max(0, (3000 * view.scale - 50) / 40));
      element.style.transform = `translate(${x(east)}px, ${y(north)}px) translate(-50%, -50%) scale(${shrink})`;
      element.style.opacity = String(opacity);
      element.toggleAttribute('data-away', opacity < 0.3);
      if (opacity > 0.3) reserved.push({ x: x(east), y: y(north), width: element.offsetWidth * 0.86 * shrink, height: element.offsetHeight * shrink });
    }
    const seen: (Mark & { element: HTMLElement; name: HTMLElement | null })[] = [];
    for (const { element, id, name } of marks) {
      const at = anchorOf(id, clock);
      if (!at) continue;
      const [px, py] = [x(at[0]), y(at[1])];
      element.style.transform = `translate(${px}px, ${py}px)`;
      const inside = px > -60 && py > -40 && px < size.width + 60 && py < size.height + 40;
      element.toggleAttribute('data-away', !inside);
      if (!inside) continue;
      let box = sizes.get(id);
      if (!box) {
        box = { width: name?.offsetWidth ?? 0, height: name?.offsetHeight ?? 0 };
        sizes.set(id, box);
      }
      seen.push({ id, x: px, y: py, ...box, first: element.matches(active), element, name });
    }
    if (now - placedAt < LABELS_EVERY_MS) return;
    placedAt = now;
    // While the map moves names keep their slots; once it rests they take the best ones.
    const resting = now - movedAt > 260;
    slots = placeNames(seen, reserved, { previous: resting && !settled ? undefined : slots, width: size.width });
    settled = resting;
    for (const { id, element, name, width, height } of seen) {
      const slot = slots.get(id) ?? null;
      element.toggleAttribute('data-nameless', slot === null);
      if (slot === null || !name) continue;
      const offset = slotOffset(slot, { width, height });
      element.style.setProperty('--dx', `${offset.x}px`);
      element.style.setProperty('--dy', `${offset.y}px`);
      const end = leaderEnd(slot, { width, height });
      element.style.setProperty('--lead', `${end ? Math.hypot(end.x, end.y) : 0}px`);
      element.style.setProperty('--turn', `${end ? Math.atan2(end.y, end.x) : 0}rad`);
    }
  }

  /** The place the camera stands at, whose own motes fill the air. */
  function nearest(): string | null {
    const { view, size } = camera;
    let best: { id: string; distance: number } | null = null;
    for (const [id, { view: [east, north, half] }] of Object.entries(SITES)) {
      const distance = Math.hypot(east - view.east, north - view.north) / half;
      if (half * view.scale * 2 > size.height * 0.34 && distance < (best?.distance ?? 1.15)) best = { id, distance };
    }
    return best?.id ?? null;
  }

  const paint = (now: number) => {
    frame = requestAnimationFrame(paint);
    // At rest the effects run at half the display's rate, and a still map only looks for new tiles.
    const resting = !camera.moving && !following && camera.view === drawn;
    if (resting && ready && skipped < (still ? 12 : 1)) { skipped += 1; return; }
    skipped = 0;
    const seconds = last > 0 ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    if (!still) clock += seconds;
    const before = drawn ?? camera.view;
    camera.step(now, seconds);
    if (following && !camera.moving) {
      const [east, north] = wandererAt(clock);
      camera.follow(east, north, 1 - Math.exp(-seconds * 3));
    }
    const { view, size } = camera;
    pan = [pan[0] - (view.east - before.east) * view.scale, pan[1] - (view.north - before.north) * view.scale];
    const shown = painting?.draw(view, { now, seconds, clock, still, near: nearest(), pan }) ?? true;
    if (view !== before) movedAt = following ? movedAt : now;
    drawn = view;
    nameMarks(now);
    lines?.setAttribute('viewBox', `${view.east - size.width / 2 / view.scale} ${-view.north - size.height / 2 / view.scale} ${size.width / view.scale} ${size.height / view.scale}`);
    if (shown && !ready) {
      ready = true;
      onReady();
    }
    // A device that cannot keep up paints fewer pixels.
    slow = seconds > 0.045 && ready && !still ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 45 && ratio > 0.75) {
      ratio = Math.max(0.75, ratio - 0.35);
      slow = 0;
      painting?.resize(size.width, size.height, ratio);
    }
  };

  // One finger or the mouse drags, two fingers pinch, the wheel zooms where it points.
  const fingers = new Map<number, { x: number; y: number }>();
  let trail: { x: number; y: number; at: number }[] = [];
  let dragging = false;
  const spot = (event: MouseEvent) => {
    const box = stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  life.listen<PointerEvent>(stage, 'pointerdown', (event) => {
    if (event.button !== 0) return;
    fingers.set(event.pointerId, spot(event));
    trail = [];
    dragging = false;
  });
  life.listen<PointerEvent>(stage, 'pointermove', (event) => {
    const from = fingers.get(event.pointerId);
    if (!from) return;
    const to = spot(event);
    if (fingers.size === 1) {
      if (!dragging && Math.hypot(to.x - from.x, to.y - from.y) < DRAG_FROM) return;
      if (!dragging) stage.setPointerCapture(event.pointerId);
      dragging = true;
      following = false;
      fingers.set(event.pointerId, to);
      camera.pan(to.x - from.x, to.y - from.y);
      trail = [...trail.filter(({ at }) => event.timeStamp - at < 90), { ...to, at: event.timeStamp }];
      return;
    }
    const before = spread();
    fingers.set(event.pointerId, to);
    const after = spread();
    stage.setPointerCapture(event.pointerId);
    following = false;
    camera.pan(after.x - before.x, after.y - before.y);
    camera.zoom(after.apart / before.apart, after.x, after.y, false);
  });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    const [first, latest] = [trail.at(0), trail.at(-1)];
    if (dragging && fingers.size === 0 && !still && first && latest && latest.at - first.at > 12 && event.timeStamp - latest.at < 60) {
      const seconds = (latest.at - first.at) / 1000;
      camera.release((latest.x - first.x) / seconds, (latest.y - first.y) / seconds);
    }
    trail = [];
  };
  life.listen<PointerEvent>(stage, 'pointerup', lift);
  life.listen<PointerEvent>(stage, 'pointercancel', lift);
  life.listen<WheelEvent>(stage, 'wheel', (event) => {
    event.preventDefault();
    following = false;
    const { x, y } = spot(event);
    const lineHeight = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32 : 1;
    // A trackpad pinch arrives as a wheel with the control key and much smaller steps.
    const step = Math.max(-0.9, Math.min(0.9, -event.deltaY * lineHeight * (event.ctrlKey ? 0.011 : 0.0021)));
    camera.zoom(Math.exp(step), x, y, !event.ctrlKey && !still);
  }, { passive: false });
  life.listen<MouseEvent>(stage, 'dblclick', (event) => {
    if ((event.target as Element).closest('button')) return;
    const { x, y } = spot(event);
    camera.zoom(2, x, y, !still);
  });
  life.listen<KeyboardEvent>(stage, 'keydown', (event) => {
    if (event.target !== stage) return;
    const move = { ArrowLeft: [90, 0], ArrowRight: [-90, 0], ArrowUp: [0, 90], ArrowDown: [0, -90] }[event.key];
    const factor = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 }[event.key];
    if (!move && !factor) return;
    event.preventDefault();
    following = false;
    if (move) camera.pan(move[0], move[1]);
    if (factor) camera.zoom(factor, undefined, undefined, !still);
  });

  resize();
  camera.flyTo(world, true);
  frame = requestAnimationFrame(paint);
  life.defer(() => { cancelAnimationFrame(frame); });

  const fly = (bounds: Bounds) => {
    painting?.prepare(camera.fitting(bounds));
    camera.flyTo(bounds, still);
    placedAt = 0;
  };
  return {
    visit(id) {
      following = id === WANDERER;
      if (following) {
        const [east, north] = wandererAt(clock + 2);
        fly([east - 330, north - 330, east + 330, north + 330]);
        return;
      }
      fly((id === null ? null : boundsOf(id)) ?? world);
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
