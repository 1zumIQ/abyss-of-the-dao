import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { clamp } from '../math';
import type { Orders } from './contract';
import { pointOn } from './overlays';

/** CSS pixels a finger or the mouse may move before it drags. */
const DRAG_FROM = 5;
/** CSS pixels an arrow key moves the view. */
const STEP = 90;
const MOVES: Readonly<Record<string, readonly [x: number, y: number]>> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
const ZOOMS: Readonly<Record<string, number>> = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 };

const isBeyond = (stage: HTMLElement, { x, y }: Readonly<{ x: number; y: number }>) => {
  const { left, top, right, bottom } = stage.getBoundingClientRect();
  return x < left || x > right || y < top || y > bottom;
};

/**
 * Moves the map as the reader asks: one finger or the mouse drags, two fingers pinch, the wheel zooms where it points,
 * and the keyboard does both. A press that moved the map is no click. The map hears where a finger rests as well, for it
 * alone knows whether something there can be held. It then takes no heed of what else that finger does until it is gone.
 */
export function listenToGestures(stage: HTMLElement, map: Pick<Orders, 'pan' | 'glide' | 'zoom' | 'grasp' | 'loosen'>, life: Lifetime): void {
  const fingers = new Map<number, { x: number; y: number }>();
  let trail: { x: number; y: number; at: number }[] = [];
  /** Whether the press, or the last one, has moved the map. */
  let dragging = false;
  /** Whether the map counts on the finger that went down, and whether that is one on a screen. */
  let [grasping, touching] = [false, false];
  const loosen = (lifted: boolean) => {
    if (grasping) map.loosen(lifted);
    grasping = false;
  };
  /** Where a pointer is on the screen: the stage itself may move under it while it changes size. */
  const pointOf = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  life.listen<PointerEvent>(stage, 'pointerdown', (event) => {
    if (event.button !== 0) return;
    fingers.set(event.pointerId, pointOf(event));
    trail = [];
    dragging = false;
    touching = event.pointerType === 'touch';
    loosen(false);
    if (fingers.size > 1) return;
    grasping = true;
    map.grasp(pointOn(stage, event.clientX, event.clientY), touching);
  });
  life.listen<PointerEvent>(stage, 'pointermove', (event) => {
    const from = fingers.get(event.pointerId);
    if (!from) return;
    const to = pointOf(event);
    if (grasping && isBeyond(stage, to)) loosen(false);
    if (fingers.size === 1) {
      if (!dragging && Math.hypot(to.x - from.x, to.y - from.y) < DRAG_FROM) return;
      if (!dragging) stage.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, to);
      map.pan(to.x - from.x, to.y - from.y, dragging ? 'move' : 'start');
      dragging = true;
      trail = [...trail.filter(({ at }) => event.timeStamp - at < 90), { ...to, at: event.timeStamp }];
      return;
    }
    const before = spread();
    fingers.set(event.pointerId, to);
    const after = spread();
    dragging = true;
    stage.setPointerCapture(event.pointerId);
    map.pan(after.x - before.x, after.y - before.y);
    map.zoom(after.apart / before.apart, pointOn(stage, after.x, after.y), false);
  });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    const [first, latest] = [trail.at(0), trail.at(-1)];
    if (dragging && fingers.size === 0 && first && latest && latest.at - first.at > 12 && event.timeStamp - latest.at < 60) {
      const seconds = (latest.at - first.at) / 1000;
      map.glide((latest.x - first.x) / seconds, (latest.y - first.y) / seconds);
    }
    trail = [];
    // Last of all, or what is held would let the trembling finger throw the map.
    loosen(event.type === 'pointerup');
  };
  life.listen<PointerEvent>(stage, 'pointerup', lift);
  life.listen<PointerEvent>(stage, 'pointercancel', lift);
  life.listen(stage, 'pointerleave', () => { loosen(false); });
  life.listen(window, 'blur', () => { loosen(false); });
  // The menu of a long touch would take the finger away.
  life.listen(stage, 'contextmenu', (event) => { if (touching && fingers.size > 0) event.preventDefault(); });
  // A key clicks as well, but presses nothing.
  life.listen<MouseEvent>(stage, 'click', (event) => { if (dragging && event.detail > 0) event.stopPropagation(); }, { capture: true });
  life.listen<WheelEvent>(stage, 'wheel', (event) => {
    event.preventDefault();
    const lineHeight = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32 : 1;
    // A trackpad pinch arrives as a wheel with the control key and much smaller steps.
    const step = clamp(-event.deltaY * lineHeight * (event.ctrlKey ? 0.011 : 0.0021), -0.9, 0.9);
    map.zoom(Math.exp(step), pointOn(stage, event.clientX, event.clientY), !event.ctrlKey);
  }, { passive: false });
  life.listen<KeyboardEvent>(stage, 'keydown', (event) => {
    if (event.target !== stage) return;
    const [move, factor] = [MOVES[event.key], ZOOMS[event.key]];
    if (!move && !factor) return;
    event.preventDefault();
    if (move) map.pan(...move);
    if (factor) map.zoom(factor);
  });
}
