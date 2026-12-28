import { bezier, mix, type Ease } from '../math';

/** The ways in which the page's stylesheets let things come and go, for what the map draws itself. */
export const EASE = {
  out: bezier(0.16, 1, 0.3, 1), spring: bezier(0.34, 1.36, 0.64, 1), soft: bezier(0, 0, 0.58, 1), leaving: bezier(0.42, 0, 1, 1),
  written: bezier(0.3, 0.4, 0.3, 1), sheen: bezier(0.35, 0, 0.35, 1), opened: bezier(0.25, 0.75, 0.3, 1), veil: bezier(0.3, 0.12, 0.4, 1),
} as const satisfies Readonly<Record<string, Ease>>;

/** How something goes from one value to the next: in so many milliseconds, or at once. */
type Way = readonly [milliseconds: number, ease: Ease];

/** A number that goes to wherever it is sent, from where it is by then. It begins where it is sent first. */
export type Eased = (target: number, now: number, way: Way) => number;
export function createEased(): Eased {
  let [from, to, begun, milliseconds]: [number, number | undefined, number, number] = [0, undefined, 0, 0];
  let ease: Ease = EASE.out;
  return (target, now, way) => {
    // A settled sign or highlight keeps the same target for most frames.
    if (target === to && (from === to || now - begun >= milliseconds)) return target;
    const at = to === undefined ? target : mix(from, to, milliseconds > 0 ? ease((now - begun) / milliseconds) : 1);
    if (target === to) return at;
    [from, to, begun, milliseconds, ease] = [at, target, now, way[0], way[1]];
    return milliseconds > 0 ? at : target;
  };
}
