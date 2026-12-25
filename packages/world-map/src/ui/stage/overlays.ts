import type { Box, Size } from './labels';

/** What React lays over the stage and never moves, as boxes on it: the tools, and the inscription that tells a location. */
export type Overlays = Readonly<{ mini: boolean; tools: readonly Box[]; tale: Box | null }>;

/** Measures what lies beside the stage in the element that holds both, marked `data-overlay`. */
export function overlaysOf(stage: HTMLElement): Overlays {
  const corner = stage.getBoundingClientRect();
  const host = stage.parentElement;
  const boxes = (kind: 'tools' | 'tale') => [...host?.querySelectorAll(`[data-overlay='${kind}']`) ?? []].map((element): Box => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - corner.left + width / 2, y: top - corner.top + height / 2, width, height };
  });
  const mini = host?.dataset.size === 'mini';
  return { mini, tools: boxes('tools'), tale: mini ? null : boxes('tale').at(0) ?? null };
}

/** Where a point of the screen is on the stage. */
export function pointOn(stage: Element, x: number, y: number): readonly [x: number, y: number] {
  const { left, top } = stage.getBoundingClientRect();
  return [x - left, y - top];
}

export function sizeOf(element: Element): Size {
  const { width, height } = element.getBoundingClientRect();
  return { width, height };
}

/** Milliseconds before its end at which a transition is looked at: one that has ended would be over for good. */
const JUST_BEFORE = 0.01;

/** Reads the layout that an element will have at the end of its transitions. */
export function atRest<T>(element: Element | null, read: () => T): T {
  const transitions = element?.getAnimations().filter((animation) => animation instanceof CSSTransition) ?? [];
  const times = transitions.map(({ currentTime }) => currentTime);
  for (const transition of transitions) transition.currentTime = Number(transition.effect?.getComputedTiming().endTime) - JUST_BEFORE;
  const found = read();
  for (const [index, transition] of transitions.entries()) transition.currentTime = times[index];
  return found;
}
