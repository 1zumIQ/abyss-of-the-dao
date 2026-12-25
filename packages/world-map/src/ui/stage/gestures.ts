import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { clamp } from '../math';
import type { Camera } from './camera';
import { pointOn } from './overlays';

/** CSS pixels a finger or the mouse may move before it drags. */
const DRAG_FROM = 5;
/** CSS pixels an arrow key moves the view. */
const STEP = 90;
const MOVES: Readonly<Record<string, readonly [x: number, y: number]>> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
const ZOOMS: Readonly<Record<string, number>> = { '+': 1.5, '=': 1.5, '-': 1 / 1.5 };

/**
 * Moves the camera as the reader asks: one finger or the mouse drags, two fingers pinch, the wheel zooms where it points,
 * and the keyboard does both. A press that moved the map is no click. `onTake` hears that the reader has taken the camera over. Nothing glides on while it is `still`.
 */
export function listenToGestures(stage: HTMLElement, camera: Camera, life: Lifetime, { still, onTake }: Readonly<{ still: () => boolean; onTake: () => void }>): void {
  const fingers = new Map<number, { x: number; y: number }>();
  let trail: { x: number; y: number; at: number }[] = [];
  /** Whether the press, or the last one, has moved the map. */
  let dragging = false;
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
  });
  life.listen<PointerEvent>(stage, 'pointermove', (event) => {
    const from = fingers.get(event.pointerId);
    if (!from) return;
    const to = pointOf(event);
    if (fingers.size === 1) {
      if (!dragging && Math.hypot(to.x - from.x, to.y - from.y) < DRAG_FROM) return;
      if (!dragging) stage.setPointerCapture(event.pointerId);
      dragging = true;
      onTake();
      fingers.set(event.pointerId, to);
      camera.pan(to.x - from.x, to.y - from.y);
      trail = [...trail.filter(({ at }) => event.timeStamp - at < 90), { ...to, at: event.timeStamp }];
      return;
    }
    const before = spread();
    fingers.set(event.pointerId, to);
    const after = spread();
    dragging = true;
    stage.setPointerCapture(event.pointerId);
    onTake();
    camera.pan(after.x - before.x, after.y - before.y);
    camera.zoom(after.apart / before.apart, ...pointOn(stage, after.x, after.y), false);
  });
  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    const [first, latest] = [trail.at(0), trail.at(-1)];
    if (dragging && fingers.size === 0 && !still() && first && latest && latest.at - first.at > 12 && event.timeStamp - latest.at < 60) {
      const seconds = (latest.at - first.at) / 1000;
      camera.release((latest.x - first.x) / seconds, (latest.y - first.y) / seconds);
    }
    trail = [];
  };
  life.listen<PointerEvent>(stage, 'pointerup', lift);
  life.listen<PointerEvent>(stage, 'pointercancel', lift);
  // A key clicks as well, but presses nothing.
  life.listen<MouseEvent>(stage, 'click', (event) => { if (dragging && event.detail > 0) event.stopPropagation(); }, { capture: true });
  life.listen<WheelEvent>(stage, 'wheel', (event) => {
    event.preventDefault();
    onTake();
    const lineHeight = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 32 : 1;
    // A trackpad pinch arrives as a wheel with the control key and much smaller steps.
    const step = clamp(-event.deltaY * lineHeight * (event.ctrlKey ? 0.011 : 0.0021), -0.9, 0.9);
    camera.zoom(Math.exp(step), ...pointOn(stage, event.clientX, event.clientY), !event.ctrlKey && !still());
  }, { passive: false });
  life.listen<MouseEvent>(stage, 'dblclick', (event) => {
    if ((event.target as Element).closest('button')) return;
    camera.zoom(2, ...pointOn(stage, event.clientX, event.clientY), !still());
  });
  life.listen<KeyboardEvent>(stage, 'keydown', (event) => {
    if (event.target !== stage) return;
    const [move, factor] = [MOVES[event.key], ZOOMS[event.key]];
    if (!move && !factor) return;
    event.preventDefault();
    onTake();
    if (move) camera.pan(...move);
    if (factor) camera.zoom(factor, undefined, undefined, !still());
  });
}
