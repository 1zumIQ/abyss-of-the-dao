/**
 * Whether every animation in an element's subtree, pseudo-elements included, has finished. One-shot motion (an
 * entrance, a reveal the reader asked for) is scoped to a class or attribute that is dropped once this holds, so the
 * keyframes do not replay when the browser shows the element again: a remount, or a styled scroll region hiding
 * its content for a moment while it remeasures. Without the Web Animations API (jsdom) it reads as settled.
 */
export function animationsSettled(element: Element): boolean {
  const animations = element.getAnimations?.({ subtree: true }) ?? [];
  return animations.every((animation) => animation.playState === 'finished');
}
