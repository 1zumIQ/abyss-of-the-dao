import type { Layout } from './contract';
import type { Box, Size } from './labels';

/** What React lays over the stage and never moves: the tools and the inscription that tells a location, as boxes on it, and the star chart. */
export type Overlays = Readonly<Layout['overlays']>;

/** How the stage goes to another size: from which, since when on the clock that all threads share, for how long, and how far it is by then at even steps of that time. */
export type Resize = NonNullable<Layout['course']>;

/** Measures what lies beside the stage in the element that holds both, marked `data-overlay`. */
export function overlaysOf(stage: HTMLElement): Overlays {
  const corner = stage.getBoundingClientRect();
  const host = stage.parentElement;
  const boxes = (kind: 'tools' | 'tale') => [...host?.querySelectorAll(`[data-overlay='${kind}']`) ?? []].map((element): Box => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - corner.left + width / 2, y: top - corner.top + height / 2, width, height };
  });
  const mini = host?.dataset.size === 'mini';
  return { mini, tools: boxes('tools'), tale: mini ? null : boxes('tale').at(0) ?? null, chart: host?.querySelector("[data-overlay='chart'], [data-overlay='details'][open]") != null };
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

/** The south-east corner of an element on the screen, in CSS pixels. */
export function cornerOf(element: Element): readonly [x: number, y: number] {
  const { right, bottom } = element.getBoundingClientRect();
  return [right, bottom];
}

/** Milliseconds before its end at which a transition is looked at: one that has ended would be over for good. */
const JUST_BEFORE = 0.01;
/** Even steps in which the way to another size is told. */
const STEPS = 60;

const transitionsOf = (element: Element) => element.getAnimations().filter((animation) => animation instanceof CSSTransition);
const resizes = ({ transitionProperty }: CSSTransition) => transitionProperty === 'width' || transitionProperty === 'height';
/** Whether an element is on its way to another size. */
export const isGrowing = (element: Element) => transitionsOf(element).some(resizes);

/** Reads the layout that an element will have at the end of its transitions, and how it goes there from the size it has. */
export function atRest<T>(element: HTMLElement, read: () => T): Readonly<{ found: T; course: Resize | null }> {
  const from = sizeOf(element);
  const transitions = transitionsOf(element);
  const times = transitions.map(({ currentTime }) => currentTime);
  const endOf = (transition: CSSTransition) => Number(transition.effect?.getComputedTiming().endTime);
  const growing = transitions.findIndex(resizes);
  let course: Resize | null = null;
  if (growing >= 0) {
    const transition = transitions[growing];
    const milliseconds = endOf(transition);
    const shares = Array.from({ length: STEPS + 1 }, (_, step) => {
      transition.currentTime = Math.min((milliseconds * step) / STEPS, milliseconds - JUST_BEFORE);
      return transition.effect?.getComputedTiming().progress ?? 1;
    });
    course = { from, begun: sharedNow() - Number(times[growing]), milliseconds, shares };
  }
  for (const transition of transitions) transition.currentTime = endOf(transition) - JUST_BEFORE;
  const found = read();
  for (const [index, transition] of transitions.entries()) transition.currentTime = times[index];
  return { found, course };
}

/** Now, on a clock that is the same on every thread. */
export const sharedNow = () => performance.timeOrigin + performance.now();
