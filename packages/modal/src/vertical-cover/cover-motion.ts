import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';

type Box = { x: number; y: number; width: number; height: number };

export type CoverLayout = {
  frame: Box;
  boxes: Map<HTMLElement, Box>;
};

function frameChildren(element: HTMLElement): HTMLElement[] {
  return Array.from(element.children).flatMap((child) => {
    if (!(child instanceof HTMLElement)) return [];
    return getComputedStyle(child).display === 'contents' ? frameChildren(child) : [child];
  });
}

const isCancelledMotion = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/**
 * Settles a motion's `finished` that failed because the animation was
 * cancelled: it fails with an `AbortError` then, which means a newer motion or
 * an unmount took over. Anything else is a failure and propagates.
 */
export function ignoreCancelledMotion<A>(motion: Effect.Effect<A, unknown>): Effect.Effect<A | void, unknown> {
  // A cancelled motion was replaced or unmounted on purpose: nothing failed.
  return motion.pipe(Effect.catchIf(isCancelledMotion, () => Effect.void));
}

export function captureCoverLayout(dialog: HTMLElement): CoverLayout {
  const nodes = [
    ...frameChildren(dialog),
    ...dialog.querySelectorAll<HTMLElement>('.c-modal-portrait-controls > *, .c-modal-portrait-preview'),
  ];
  return {
    frame: dialog.getBoundingClientRect(),
    boxes: new Map(nodes.map((node) => [node, node.getBoundingClientRect()])),
  };
}

/** Resize the frame on the compositor while keeping text and portrait pixels undistorted. */
export function animateCoverMotion(dialog: HTMLElement, before: CoverLayout, duration: number) {
  const after = captureCoverLayout(dialog);
  const media = dialog.querySelector<HTMLElement>('.c-modal-cover__media, .c-modal-portrait__media, .c-lore__media');
  const stage = media?.querySelector<HTMLElement>('.c-modal-media__stage');
  const style = getComputedStyle(dialog);
  const imageAspect = Number.parseFloat(style.getPropertyValue('--modal-image-aspect'));
  const animations: Animation[] = [];
  const origins = new Map<HTMLElement, string>();
  const timing = {
    duration,
    easing: style.getPropertyValue('--ease-standard').trim() || 'ease-out',
  };
  const mix = (a: number, b: number, progress: number) => a + (b - a) * progress;
  const interpolate = (a: Box, b: Box, p: number): Box => ({
    x: mix(a.x, b.x, p), y: mix(a.y, b.y, p),
    width: mix(a.width, b.width, p), height: mix(a.height, b.height, p),
  });
  // Inverse scales need intermediate samples: interpolating just their end points stretches text.
  const frames = (read: (progress: number) => Keyframe) => Array.from({ length: 25 }, (_, index) => ({
    ...read(index / 24), offset: index / 24,
  }));
  const animate = (node: HTMLElement, keyframes: Keyframe[], origin: string) => {
    origins.set(node, node.style.transformOrigin);
    node.style.transformOrigin = origin;
    animations.push(node.animate(keyframes, timing));
  };
  const root = after.frame;
  animate(dialog, frames((p) => {
    const box = interpolate(before.frame, root, p);
    return {
      translate: `${box.x - root.x}px ${box.y - root.y}px`,
      scale: `${box.width / root.width} ${box.height / root.height}`,
    };
  }), '0 0');

  const oldMedia = media && before.boxes.get(media);
  const newMedia = media && after.boxes.get(media);
  for (const [node, target] of after.boxes) {
    const source = before.boxes.get(node) ?? target;
    const inMedia = node !== media && media?.contains(node) && oldMedia && newMedia;
    const parentBefore = inMedia ? oldMedia : before.frame;
    const parentAfter = inMedia ? newMedia : root;
    const transform = getComputedStyle(node).transform;
    const base = transform === 'none' ? new DOMMatrix() : new DOMMatrix(transform);
    animate(node, frames((p) => {
      const parent = interpolate(parentBefore, parentAfter, p);
      const box = interpolate(source, target, p);
      const scaleX = parent.width / parentAfter.width;
      const scaleY = parent.height / parentAfter.height;
      const ownScaleX = node === media ? box.width / target.width : 1;
      const ownScaleY = node === media ? box.height / target.height : 1;
      const x = ownScaleX / scaleX;
      const y = ownScaleY / scaleY;
      return {
        translate: `${(box.x - parent.x) / scaleX - (target.x - parentAfter.x) + (1 - x) * base.e}px ${(box.y - parent.y) / scaleY - (target.y - parentAfter.y) + (1 - y) * base.f}px`,
        scale: `${x} ${y}`,
      };
    }), '0 0');
  }
  if (stage && oldMedia && newMedia) {
    const hasImage = Boolean(stage.querySelector('img')) && imageAspect > 0;
    const fit = (box: Box) => Math.min(box.width / imageAspect, box.height);
    animate(stage, frames((p) => {
      const box = interpolate(oldMedia, newMedia, p);
      const fitScale = hasImage ? fit(box) / fit(newMedia) : 1;
      return { scale: `${fitScale / (box.width / newMedia.width)} ${fitScale / (box.height / newMedia.height)}` };
    }), '50% 50%');
  }
  let cleaned = false;
  const cancel = () => {
    if (cleaned) return;
    cleaned = true;
    for (const animation of animations) animation.cancel();
    for (const [node, origin] of origins) node.style.transformOrigin = origin;
  };
  // The caller forks it at once; the first failed animation stops the others.
  const finished: Effect.Effect<void, unknown> = Effect.forEach(
    animations,
    (animation) => awaitPort(animation.finished),
    { concurrency: 'unbounded', discard: true },
  ).pipe(Effect.ensuring(Effect.sync(cancel)));
  return { cancel, finished };
}
